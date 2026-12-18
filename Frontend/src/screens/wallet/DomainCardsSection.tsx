import React, { useState, useEffect, useMemo } from 'react';
import {
  Compass,
  Search,
  Filter,
  ExternalLink,
  Plus,
  CheckCircle2,
  Video,
  BarChart2,
  Palette,
  BookOpen,
  Code,
  Layers,
  Zap,
  Volume2,
  Briefcase,
  Send,
  Activity,
  Shield,
  ChevronDown,
  ChevronUp,
  Sparkles,
  Check,
  AlertCircle,
  X,
  DollarSign,
  Users,
  Home,
  Cpu,
  Atom,
  Landmark,
  Plane,
  ShoppingBag,
  Factory,
  Sprout,
  Newspaper,
  Globe,
  Building,
  Car,
  Trophy,
  Shirt,
  Utensils,
  Heart,
  GraduationCap,
  Lock,
  ArrowRight,
  Info,
} from 'lucide-react';
import { Surface } from '../../components/common/Surface';
import { Button } from '../../components/common/Button';
import { Badge } from '../../components/common/Badge';
import { apiClient } from '../../api/client';
import { DomainCard, DomainCardTool } from '../../types';
import { sanitizeExternalNavigationUrl } from '../../utils/urlSecurity';

// Fallback seed definitions for all 33 domains to guarantee instant, resilient rendering
const ALL_33_DOMAINS_SEED: Array<Omit<DomainCard, 'tools' | 'totalTools' | 'hasFreeTier'>> = [
  {
    id: 'education-learning',
    title: 'Education & Learning',
    description:
      'AI tutoring, academic writing, research paper summarization, and exam preparation.',
    category: 'Research & RAG',
    keyCapabilities: [
      'Document Analysis',
      'PDF Summarization',
      'Tutoring Q&A',
      'Language Practice',
    ],
    subdomains: ['Tutoring', 'Exam Preparation', 'Academic Writing', 'Paper Summarization'],
    targetAudience: 'both',
    icon: 'BookOpen',
  },
  {
    id: 'software-technology',
    title: 'Software & Technology',
    description:
      'Agentic coding, multi-file refactoring, code review, debugging, and terminal workflows.',
    category: 'Agentic Coding',
    keyCapabilities: [
      'Code Completion',
      'Multi-file Agent Composer',
      'Terminal Traceback Debugging',
      'API Integration',
    ],
    subdomains: ['Coding Assistants', 'Agentic Coding', 'Debugging', 'Web Development'],
    targetAudience: 'both',
    icon: 'Code',
  },
  {
    id: 'research-knowledge',
    title: 'Research & Knowledge',
    description:
      'Deep academic literature discovery, semantic paper search, fact-checking, and citation analysis.',
    category: 'Research & RAG',
    keyCapabilities: [
      'Semantic Search',
      'Citation Verification',
      'Literature Review',
      'Deep Reasoning',
    ],
    subdomains: ['Academic Research', 'Market Research', 'Fact Checking', 'Literature Review'],
    targetAudience: 'both',
    icon: 'Compass',
  },
  {
    id: 'data-analytics',
    title: 'Data & Analytics',
    description:
      'Tabular data analysis, automated regression modeling, interactive charts, and SQL querying.',
    category: 'Data Analysis',
    keyCapabilities: [
      'Python Sandbox Execution',
      'Chart Rendering',
      'CSV Data Ingestion',
      'SQL Generation',
    ],
    subdomains: [
      'Excel & CSV Analysis',
      'Data Visualization',
      'Statistical Modeling',
      'SQL & Databases',
    ],
    targetAudience: 'both',
    icon: 'BarChart2',
  },
  {
    id: 'business',
    title: 'Business',
    description:
      'Executive decision support, pitch decks, workflow orchestration, and competitive intelligence.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Executive Strategy',
      'Pitch Deck Generation',
      'Business Model Canvas',
      'Competitor Intelligence',
    ],
    subdomains: [
      'Business Strategy',
      'Market Analysis',
      'Financial Planning',
      'Executive Presentations',
    ],
    targetAudience: 'both',
    icon: 'Briefcase',
  },
  {
    id: 'marketing',
    title: 'Marketing',
    description: 'Growth copywriting, SEO optimization, email campaigns, and audience engagement.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Growth Copywriting',
      'SEO Keyword Optimization',
      'Email Campaign Sequences',
      'Ad Creative Copy',
    ],
    subdomains: ['Content Marketing', 'SEO Optimization', 'Social Media', 'Email Campaigns'],
    targetAudience: 'both',
    icon: 'Send',
  },
  {
    id: 'design-creative',
    title: 'Design & Creative',
    description: 'Photorealistic image synthesis, vector art, UI mockups, and visual branding.',
    category: 'Image & Vision',
    keyCapabilities: [
      'Photorealistic Image Generation',
      'Inpainting & Style Transfer',
      'UI Vector Drafting',
      'Visual Branding',
    ],
    subdomains: ['Graphic Design', 'UI/UX Mockups', 'Concept Art', 'Branding & Social Assets'],
    targetAudience: 'both',
    icon: 'Palette',
  },
  {
    id: 'video',
    title: 'Video',
    description:
      'Cinematic video generation, timeline editing, automatic subtitling, and AI avatars.',
    category: 'Video',
    keyCapabilities: [
      'Cinematic Video Generation',
      'Camera Motion Control',
      'Timeline Video Editing',
      'Automatic Subtitling',
    ],
    subdomains: ['Text-to-Video', 'Image-to-Video Motion', 'Timeline Video Editing', 'Subtitling'],
    targetAudience: 'both',
    icon: 'Video',
  },
  {
    id: 'audio-voice',
    title: 'Audio & Voice',
    description: 'Voice cloning, studio speech synthesis, podcast editing, and music generation.',
    category: 'Audio & Voice',
    keyCapabilities: [
      'Voice Cloning',
      'Text-to-Speech Synthesis',
      'Audio Stem Separation',
      'Podcast Noise Reduction',
    ],
    subdomains: ['Text-to-Speech', 'Voice Cloning', 'Podcast Editing', 'Music Generation'],
    targetAudience: 'both',
    icon: 'Volume2',
  },
  {
    id: 'health-wellness',
    title: 'Health & Wellness',
    description:
      'Clinical literature review, diagnostic assistance, symptom analysis, and wellness tracking.',
    category: 'Research & RAG',
    keyCapabilities: [
      'Clinical Literature Synthesis',
      'Symptom Research',
      'Medical Imaging Pre-screening',
      'Nutritional Guidance',
    ],
    subdomains: ['Clinical Research', 'Medical Q&A', 'Health Tracking', 'Wellness Planning'],
    targetAudience: 'both',
    icon: 'Activity',
  },
  {
    id: 'finance',
    title: 'Finance',
    description:
      'Financial modeling, portfolio analysis, automated accounting, and valuation synthesis.',
    category: 'Data Analysis',
    keyCapabilities: [
      'Financial Statement Analysis',
      'Discounted Cash Flow Modeling',
      'Portfolio Optimization',
      'Expense Auditing',
    ],
    subdomains: ['Financial Modeling', 'Accounting Automation', 'Investment Analysis', 'Budgeting'],
    targetAudience: 'both',
    icon: 'DollarSign',
  },
  {
    id: 'legal',
    title: 'Legal',
    description:
      'Contract analysis, legal clause extraction, regulatory compliance, and risk auditing.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Contract Risk Analysis',
      'Redlining & Clause Extraction',
      'Regulatory Compliance Check',
      'Legal Research Synthesis',
    ],
    subdomains: [
      'Contract Review',
      'Regulatory Compliance',
      'Legal Drafting',
      'Intellectual Property',
    ],
    targetAudience: 'both',
    icon: 'Shield',
  },
  {
    id: 'hr-recruitment',
    title: 'HR & Recruitment',
    description: 'Talent sourcing, resume parsing, candidate evaluation, and interview planning.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Resume Parsing & Screening',
      'Job Description Generation',
      'Interview Question Synthesis',
      'Employee Onboarding Workflows',
    ],
    subdomains: [
      'Candidate Screening',
      'Talent Sourcing',
      'Interview Preparation',
      'Performance Reviews',
    ],
    targetAudience: 'both',
    icon: 'Users',
  },
  {
    id: 'real-estate',
    title: 'Real Estate',
    description: 'Property valuation, market comps, virtual staging, and architectural floorplans.',
    category: 'Image & Vision',
    keyCapabilities: [
      'Automated Property Valuation',
      'Virtual Interior Staging',
      'Floorplan Layout Extraction',
      'Commercial Lease Summarization',
    ],
    subdomains: ['Property Valuation', 'Virtual Staging', 'Lease Analysis', 'Market Comps'],
    targetAudience: 'both',
    icon: 'Home',
  },
  {
    id: 'engineering',
    title: 'Engineering',
    description:
      'CAD design, structural simulation, thermal analysis, and embedded systems modeling.',
    category: 'Agentic Coding',
    keyCapabilities: [
      'Generative CAD Component Design',
      'Finite Element Analysis Interpretation',
      'Simulation Parameter Tuning',
    ],
    subdomains: [
      'CAD Modeling',
      'Structural Engineering',
      'Electrical Schematics',
      'Thermal Analysis',
    ],
    targetAudience: 'both',
    icon: 'Cpu',
  },
  {
    id: 'science',
    title: 'Science',
    description:
      'Molecular dynamics, bioinformatics, protein folding, and experimental simulation.',
    category: 'Research & RAG',
    keyCapabilities: [
      'Molecular Structure Visualization',
      'Bioinformatics Alignment',
      'Hypothesis Generation',
      'Experimental Design',
    ],
    subdomains: [
      'Bioinformatics',
      'Computational Chemistry',
      'Physics Simulations',
      'Scientific Publishing',
    ],
    targetAudience: 'both',
    icon: 'Atom',
  },
  {
    id: 'government-govtech',
    title: 'Government & GovTech',
    description:
      'Civic services, policy analysis, public records retrieval, and constituent comms.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Policy Document Summarization',
      'Grant RFP Matching',
      'Constituent Inquiry Routing',
      'Public Records Search',
    ],
    subdomains: ['Policy Analysis', 'Civic Portals', 'Grant Writing', 'Public Safety'],
    targetAudience: 'both',
    icon: 'Landmark',
  },
  {
    id: 'travel-hospitality',
    title: 'Travel & Hospitality',
    description:
      'Itinerary planning, dynamic pricing, concierge bots, and guest sentiment analysis.',
    category: 'Automation',
    keyCapabilities: [
      'Multi-city Itinerary Synthesis',
      'Dynamic Hotel Rate Comparison',
      'Multilingual Guest Concierge',
    ],
    subdomains: [
      'Itinerary Generation',
      'Concierge AI',
      'Hospitality CRM',
      'Local Recommendations',
    ],
    targetAudience: 'both',
    icon: 'Plane',
  },
  {
    id: 'retail-e-commerce',
    title: 'Retail & E-commerce',
    description:
      'Product catalog tagging, recommendation engines, inventory forecasting, and pricing.',
    category: 'Automation',
    keyCapabilities: [
      'Automated Product Tagging',
      'Dynamic Bundle Recommendations',
      'Customer Review Sentiment Mining',
    ],
    subdomains: [
      'Catalog Management',
      'Personalized Recommendations',
      'Demand Forecasting',
      'Cart Recovery',
    ],
    targetAudience: 'both',
    icon: 'ShoppingBag',
  },
  {
    id: 'manufacturing',
    title: 'Manufacturing',
    description:
      'Predictive maintenance, supply chain optimization, and production defect detection.',
    category: 'Automation',
    keyCapabilities: [
      'Visual Defect Inspection',
      'Machine Telemetry Anomaly Detection',
      'Supply Chain Lead-Time Forecasting',
    ],
    subdomains: [
      'Predictive Maintenance',
      'Quality Inspection',
      'Supply Chain Optimization',
      'Shop Floor Scheduling',
    ],
    targetAudience: 'both',
    icon: 'Factory',
  },
  {
    id: 'agriculture',
    title: 'Agriculture',
    description:
      'Crop yield prediction, satellite soil analysis, pest detection, and precision irrigation.',
    category: 'Data Analysis',
    keyCapabilities: [
      'Crop Health Image Diagnosis',
      'Soil Moisture Saturation Modeling',
      'Fertilizer Optimization Schedules',
    ],
    subdomains: [
      'Crop Monitoring',
      'Pest Identification',
      'Precision Irrigation',
      'Yield Forecasting',
    ],
    targetAudience: 'both',
    icon: 'Sprout',
  },
  {
    id: 'media-journalism',
    title: 'Media & Journalism',
    description:
      'Fact-checking, automated news drafting, investigative journalism, and headline synthesis.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Automated Source Cross-Referencing',
      'Audio Interview Transcription',
      'Headline A/B Generation',
    ],
    subdomains: [
      'Investigative Research',
      'Automated Reporting',
      'Interview Transcription',
      'Headline Optimization',
    ],
    targetAudience: 'both',
    icon: 'Newspaper',
  },
  {
    id: 'communication-languages',
    title: 'Communication & Languages',
    description:
      'Real-time multilingual translation, cultural localization, and speech-to-speech chat.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Idiomatic Cross-Language Translation',
      'Tone & Politeness Calibration',
      'Dubbing Lip-Sync Generation',
    ],
    subdomains: [
      'Multilingual Translation',
      'Speech Translation',
      'Cultural Localization',
      'Grammar Correction',
    ],
    targetAudience: 'both',
    icon: 'Globe',
  },
  {
    id: 'personal-productivity',
    title: 'Personal Productivity',
    description:
      'Calendar scheduling, automated email triage, note-taking, and daily habit tracking.',
    category: 'Automation',
    keyCapabilities: [
      'Meeting Action Item Extraction',
      'Inbox Triage & Response Drafting',
      'Habit & Goal Tracking Synthesizer',
    ],
    subdomains: ['Calendar Scheduling', 'Email Automation', 'Smart Note-Taking', 'Task Management'],
    targetAudience: 'both',
    icon: 'Zap',
  },
  {
    id: 'creator-economy',
    title: 'Creator Economy',
    description:
      'Thumbnail generation, YouTube script drafting, short-form clipping, and sponsorships.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Viral Hook Generation',
      'Long-to-Short Video Clipping',
      'Thumbnail A/B Prompting',
      'Sponsor Pitch Drafting',
    ],
    subdomains: [
      'YouTube Scripting',
      'Short-form Video Repurposing',
      'Thumbnail Concepting',
      'Sponsorship Management',
    ],
    targetAudience: 'both',
    icon: 'Sparkles',
  },
  {
    id: 'architecture-construction',
    title: 'Architecture & Construction',
    description:
      'BIM modeling, generative architectural layouts, site safety, and cost estimation.',
    category: 'Image & Vision',
    keyCapabilities: [
      'BIM Element Parsing',
      'Generative Floorplan Optimization',
      'Construction Cost Estimation',
    ],
    subdomains: [
      'Architectural Rendering',
      'BIM Modeling',
      'Construction Safety Audits',
      'Cost Estimation',
    ],
    targetAudience: 'both',
    icon: 'Building',
  },
  {
    id: 'automotive',
    title: 'Automotive',
    description:
      'Autonomous driving perception, telemetry analysis, predictive maintenance, and EV routing.',
    category: 'Automation',
    keyCapabilities: [
      'Telemetry Anomaly Detection',
      'EV Battery Health Prediction',
      'Routing Optimization',
    ],
    subdomains: [
      'Vehicle Telemetry',
      'Autonomous Perception',
      'EV Charging Optimization',
      'Fleet Diagnostics',
    ],
    targetAudience: 'both',
    icon: 'Car',
  },
  {
    id: 'sports',
    title: 'Sports',
    description:
      'Athletic performance analytics, video play breakdown, and game strategy modeling.',
    category: 'Data Analysis',
    keyCapabilities: [
      'Video Motion Tracking',
      'Game Strategy Optimization',
      'Injury Risk Factor Modeling',
    ],
    subdomains: [
      'Player Tracking',
      'Game Film Breakdown',
      'Injury Prevention',
      'Tactical Analysis',
    ],
    targetAudience: 'both',
    icon: 'Trophy',
  },
  {
    id: 'fashion',
    title: 'Fashion',
    description:
      'Virtual try-on, trend forecasting, apparel pattern design, and sustainable supply.',
    category: 'Image & Vision',
    keyCapabilities: [
      'Photorealistic Virtual Try-On',
      'Trend Sentiment Forecasting',
      'Generative Pattern Drafting',
    ],
    subdomains: ['Virtual Try-On', 'Trend Forecasting', 'Apparel Design', 'Supply Chain Tracing'],
    targetAudience: 'both',
    icon: 'Shirt',
  },
  {
    id: 'food-restaurants',
    title: 'Food & Restaurants',
    description:
      'Recipe formulation, menu engineering, kitchen inventory, and food safety compliance.',
    category: 'Automation',
    keyCapabilities: [
      'Flavor Profile Chemistry Pairing',
      'Menu Cost & Margin Optimization',
      'Kitchen Inventory Depletion Forecasting',
    ],
    subdomains: [
      'Recipe Formulation',
      'Menu Engineering',
      'Kitchen Inventory',
      'Food Safety Auditing',
    ],
    targetAudience: 'both',
    icon: 'Utensils',
  },
  {
    id: 'nonprofit-social-impact',
    title: 'Nonprofit & Social Impact',
    description:
      'Grant proposal drafting, donor engagement, impact assessment, and volunteer routing.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'Grant Proposal Narrative Drafting',
      'Donor Segmentation & Appeal Personalization',
      'Social Return on Investment (SROI) Modeling',
    ],
    subdomains: [
      'Grant Writing',
      'Donor Communications',
      'Impact Measurement',
      'Volunteer Management',
    ],
    targetAudience: 'both',
    icon: 'Heart',
  },
  {
    id: 'career-professional-development',
    title: 'Career & Professional Development',
    description:
      'Mock interview simulation, resume tailoring, skill gap analysis, and career mapping.',
    category: 'Reasoning & Writing',
    keyCapabilities: [
      'ATS Resume Optimization',
      'AI Video Mock Interview Simulation',
      'Skill Gap Competency Mapping',
    ],
    subdomains: ['Resume Building', 'Mock Interviews', 'Skill Gap Analysis', 'Career Pathing'],
    targetAudience: 'both',
    icon: 'GraduationCap',
  },
  {
    id: 'security-risk',
    title: 'Security & Risk',
    description:
      'Static code security auditing, threat detection, log anomaly analysis, and fraud prevention.',
    category: 'Agentic Coding',
    keyCapabilities: [
      'Static Code Security Auditing',
      'Log Anomaly Detection',
      'Phishing Simulation Generation',
      'Cloud IAM Policy Verification',
    ],
    subdomains: [
      'Vulnerability Scanning',
      'SIEM Log Analysis',
      'Fraud Detection',
      'Compliance Audits',
    ],
    targetAudience: 'both',
    icon: 'Lock',
  },
];

interface DomainCardsSectionProps {
  onAddTool: (tool: { id: string; name: string; category?: any }) => void;
  onOpenConfirmation: (tool: { id: string; name: string }) => void;
  onOpenToolDetail?: (tool: any) => void;
  userToolIds: string[];
  userTools?: any[];
  confirmedToolIds: string[];
  catalog?: any[];
}

export const DomainCardsSection: React.FC<DomainCardsSectionProps> = ({
  onAddTool,
  onOpenConfirmation,
  onOpenToolDetail,
  userToolIds,
  userTools = [],
  confirmedToolIds,
  catalog = [],
}) => {
  const [domainCards, setDomainCards] = useState<DomainCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'All' | 'Covered' | 'Gaps'>('All');
  const [pricingFilter, setPricingFilter] = useState<'All' | 'Free' | 'Paid'>('All');
  const [selectedViewDomain, setSelectedViewDomain] = useState<DomainCard | null>(null);

  useEffect(() => {
    let isMounted = true;
    apiClient
      .getDomainCards()
      .then((res: any) => {
        if (isMounted && res && Array.isArray(res.domains) && res.domains.length > 0) {
          setDomainCards(res.domains);
        } else if (isMounted) {
          // Fallback to all 33 seed domains
          setDomainCards(
            ALL_33_DOMAINS_SEED.map((seed) => ({
              ...seed,
              tools: [],
              totalTools: 0,
              hasFreeTier: false,
            }))
          );
        }
      })
      .catch((err: any) => {
        console.warn('Failed to fetch domain cards, using fallback:', err);
        if (isMounted) {
          setDomainCards(
            ALL_33_DOMAINS_SEED.map((seed) => ({
              ...seed,
              tools: [],
              totalTools: 0,
              hasFreeTier: false,
            }))
          );
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, []);

  // Icon mapping for all 33 domains
  const getDomainIcon = (iconName: string) => {
    switch (iconName) {
      case 'BookOpen':
        return <BookOpen size={18} />;
      case 'Code':
        return <Code size={18} />;
      case 'Compass':
        return <Compass size={18} />;
      case 'BarChart2':
        return <BarChart2 size={18} />;
      case 'Briefcase':
        return <Briefcase size={18} />;
      case 'Send':
        return <Send size={18} />;
      case 'Palette':
        return <Palette size={18} />;
      case 'Video':
        return <Video size={18} />;
      case 'Volume2':
        return <Volume2 size={18} />;
      case 'Activity':
        return <Activity size={18} />;
      case 'DollarSign':
        return <DollarSign size={18} />;
      case 'Shield':
        return <Shield size={18} />;
      case 'Users':
        return <Users size={18} />;
      case 'Home':
        return <Home size={18} />;
      case 'Cpu':
        return <Cpu size={18} />;
      case 'Atom':
        return <Atom size={18} />;
      case 'Landmark':
        return <Landmark size={18} />;
      case 'Plane':
        return <Plane size={18} />;
      case 'ShoppingBag':
        return <ShoppingBag size={18} />;
      case 'Factory':
        return <Factory size={18} />;
      case 'Sprout':
        return <Sprout size={18} />;
      case 'Newspaper':
        return <Newspaper size={18} />;
      case 'Globe':
        return <Globe size={18} />;
      case 'Zap':
        return <Zap size={18} />;
      case 'Sparkles':
        return <Sparkles size={18} />;
      case 'Building':
        return <Building size={18} />;
      case 'Car':
        return <Car size={18} />;
      case 'Trophy':
        return <Trophy size={18} />;
      case 'Shirt':
        return <Shirt size={18} />;
      case 'Utensils':
        return <Utensils size={18} />;
      case 'Heart':
        return <Heart size={18} />;
      case 'GraduationCap':
        return <GraduationCap size={18} />;
      case 'Lock':
        return <Lock size={18} />;
      default:
        return <Compass size={18} />;
    }
  };

  // Helper to determine user tools that cover a specific domain
  const getDomainUserTools = (card: DomainCard) => {
    const cardTitleLower = card.title.toLowerCase();
    const cardCategoryLower = (card.category || '').toLowerCase();

    // 1. Direct match on card.tools with userToolIds
    const toolsInCard = card.tools || [];
    const directUserTools = toolsInCard.filter((t) => userToolIds.includes(t.id));
    if (directUserTools.length > 0) return directUserTools;

    // 2. Fallback check across userTools (by domain string or category)
    if (userTools && userTools.length > 0) {
      const matched = userTools.filter((ut: any) => {
        const utDomains = Array.isArray(ut.domains)
          ? ut.domains.map((d: string) => d.toLowerCase())
          : [];
        const utCategory = (ut.category || '').toLowerCase();
        return (
          utDomains.includes(cardTitleLower) || (utCategory && utCategory === cardCategoryLower)
        );
      });
      return matched.map((ut: any) => ({
        id: ut.toolId || ut.id,
        name: ut.name || ut.toolName || ut.toolId,
        provider: ut.provider || 'AI Provider',
        description: ut.description || '',
        capabilities: ut.capabilities || [],
        officialWebsite: ut.officialWebsite || ut.websiteUrl || '',
        pricingSummary: ut.pricing || 'Free tier available',
        pricingType: 'FREEMIUM',
        freeTierAvailable: true,
      }));
    }

    return [];
  };

  // Helper to get recommended catalog tools for a missing domain
  const getDomainRecommendedTools = (card: DomainCard) => {
    const toolsInCard = card.tools || [];
    // Tools in this domain that the user does NOT have
    const nonUserTools = toolsInCard.filter((t) => !userToolIds.includes(t.id));
    if (nonUserTools.length > 0) return nonUserTools;

    // If card.tools is empty, check global catalog for category or domain matches
    if (catalog && catalog.length > 0) {
      const cardTitleLower = card.title.toLowerCase();
      const cardCategoryLower = (card.category || '').toLowerCase();
      const catalogMatches = catalog.filter((catTool: any) => {
        if (userToolIds.includes(catTool.id)) return false;
        const catDomains = (catTool.domains || []).map((d: string) => d.toLowerCase());
        const catCategory = (catTool.category || '').toLowerCase();
        return catDomains.includes(cardTitleLower) || catCategory === cardCategoryLower;
      });
      return catalogMatches.map((catTool: any) => ({
        id: catTool.id,
        name: catTool.name,
        provider: catTool.provider || 'AI Provider',
        description: catTool.description || '',
        capabilities: catTool.capabilities || [],
        officialWebsite: catTool.officialWebsite || catTool.websiteUrl || '',
        pricingSummary: catTool.pricingDetails?.summary || catTool.pricing || 'Free tier available',
        pricingType: catTool.pricingDetails?.type || 'FREEMIUM',
        freeTierAvailable: Boolean(catTool.pricingDetails?.freeTierAvailable ?? true),
      }));
    }

    return [];
  };

  // Statistics calculation across all 33 domains
  const stats = useMemo(() => {
    const total = domainCards.length || 33;
    let coveredCount = 0;

    domainCards.forEach((c) => {
      const userToolsInDomain = getDomainUserTools(c);
      if (userToolsInDomain.length > 0) {
        coveredCount += 1;
      }
    });

    const gapsCount = Math.max(0, total - coveredCount);
    const coveragePercentage = total > 0 ? Math.round((coveredCount / total) * 100) : 0;

    return {
      total,
      coveredCount,
      gapsCount,
      coveragePercentage,
    };
  }, [domainCards, userToolIds, userTools]);

  // Filtered domains list
  const filteredDomains = useMemo(() => {
    return domainCards.filter((card) => {
      const userToolsInDomain = getDomainUserTools(card);
      const isCovered = userToolsInDomain.length > 0;

      // Status filter
      if (statusFilter === 'Covered' && !isCovered) return false;
      if (statusFilter === 'Gaps' && isCovered) return false;

      // Pricing filter
      if (pricingFilter === 'Free' && !card.hasFreeTier) return false;
      if (pricingFilter === 'Paid' && card.hasFreeTier && (card.totalTools || 0) <= 1) return false;

      // Search query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = card.title.toLowerCase().includes(q);
        const matchesDesc = card.description.toLowerCase().includes(q);
        const matchesCap = (card.keyCapabilities || []).some((c) => c.toLowerCase().includes(q));
        const matchesSub = (card.subdomains || []).some((s) => s.toLowerCase().includes(q));
        const matchesTools = (card.tools || []).some(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.provider.toLowerCase().includes(q) ||
            (t.description || '').toLowerCase().includes(q)
        );

        return matchesTitle || matchesDesc || matchesCap || matchesSub || matchesTools;
      }

      return true;
    });
  }, [domainCards, statusFilter, pricingFilter, searchQuery, userToolIds, userTools]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* =====================================================================
          1. UNIFIED DASHBOARD HEADER: COVERAGE & CAPABILITY GAPS
          ===================================================================== */}
      <div
        style={{
          backgroundColor: '#ffffff',
          borderRadius: '16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 2px 4px rgba(0,0,0,0.03)',
          padding: '24px 28px',
          display: 'flex',
          flexDirection: 'column',
          gap: '20px',
        }}
      >
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            flexWrap: 'wrap',
            gap: '16px',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
              <Compass size={22} color="#6366f1" />
              <h1
                style={{
                  margin: 0,
                  fontSize: '22px',
                  fontWeight: 800,
                  color: '#0f172a',
                  letterSpacing: '-0.02em',
                }}
              >
                Toolkit Coverage & Capability Gaps
              </h1>
            </div>
            <p
              style={{
                margin: 0,
                fontSize: '13.5px',
                color: '#64748b',
                maxWidth: '720px',
                lineHeight: 1.5,
              }}
            >
              Comprehensive domain exploration across all 33 AI ecosystem domains. Review your
              covered capabilities, identify critical workflow gaps, and inspect verified tools for
              each domain.
            </p>
          </div>

          {/* Quick Coverage Pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '8px',
              padding: '6px 14px',
              borderRadius: '9999px',
              backgroundColor: stats.coveragePercentage >= 50 ? '#ecfdf5' : '#eef2ff',
              border: `1px solid ${stats.coveragePercentage >= 50 ? '#a7f3d0' : '#e0e7ff'}`,
            }}
          >
            <Sparkles size={14} color={stats.coveragePercentage >= 50 ? '#059669' : '#6366f1'} />
            <span
              style={{
                fontSize: '12.5px',
                fontWeight: 800,
                color: stats.coveragePercentage >= 50 ? '#065f46' : '#4338ca',
              }}
            >
              {stats.coveragePercentage}% Domain Coverage
            </span>
          </div>
        </div>

        {/* 4 Metrics Metric Cards Grid */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '14px',
          }}
        >
          {/* Card 1: Total Domains */}
          <div
            style={{
              padding: '14px 18px',
              borderRadius: '12px',
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: '#64748b',
                textTransform: 'uppercase',
              }}
            >
              Total Domains
            </div>
            <div
              style={{ fontSize: '26px', fontWeight: 900, color: '#0f172a', margin: '4px 0 2px' }}
            >
              {stats.total}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b' }}>Ecosystem taxonomy</div>
          </div>

          {/* Card 2: Covered Domains */}
          <div
            style={{
              padding: '14px 18px',
              borderRadius: '12px',
              backgroundColor: '#ecfdf5',
              border: '1px solid #a7f3d0',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: '#065f46',
                textTransform: 'uppercase',
              }}
            >
              Covered Domains
            </div>
            <div
              style={{ fontSize: '26px', fontWeight: 900, color: '#047857', margin: '4px 0 2px' }}
            >
              {stats.coveredCount}
            </div>
            <div style={{ fontSize: '12px', color: '#065f46' }}>Tools in My Toolkit</div>
          </div>

          {/* Card 3: Missing Domains */}
          <div
            style={{
              padding: '14px 18px',
              borderRadius: '12px',
              backgroundColor: '#fffbeb',
              border: '1px solid #fde68a',
            }}
          >
            <div
              style={{
                fontSize: '11px',
                fontWeight: 800,
                color: '#92400e',
                textTransform: 'uppercase',
              }}
            >
              Missing Domains
            </div>
            <div
              style={{ fontSize: '26px', fontWeight: 900, color: '#b45309', margin: '4px 0 2px' }}
            >
              {stats.gapsCount}
            </div>
            <div style={{ fontSize: '12px', color: '#92400e' }}>Identified capability gaps</div>
          </div>

          {/* Card 4: Dynamic Progress Bar */}
          <div
            style={{
              padding: '14px 18px',
              borderRadius: '12px',
              backgroundColor: '#ffffff',
              border: '1px solid #e2e8f0',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: '8px',
              }}
            >
              <span
                style={{
                  fontSize: '11px',
                  fontWeight: 800,
                  color: '#64748b',
                  textTransform: 'uppercase',
                }}
              >
                Coverage Progress
              </span>
              <span style={{ fontSize: '12px', fontWeight: 800, color: '#4338ca' }}>
                {stats.coveragePercentage}%
              </span>
            </div>
            <div
              style={{
                width: '100%',
                height: '8px',
                borderRadius: '9999px',
                backgroundColor: '#f1f5f9',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${stats.coveragePercentage}%`,
                  height: '100%',
                  borderRadius: '9999px',
                  backgroundColor: '#6366f1',
                  transition: 'width 0.4s ease',
                }}
              />
            </div>
            <div style={{ fontSize: '11.5px', color: '#64748b', marginTop: '6px' }}>
              {stats.coveredCount} of {stats.total} domains covered
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          2. SEARCH AND FILTERING BAR
          ===================================================================== */}
      <Surface
        variant="bordered"
        radius="lg"
        padding="md"
        style={{
          backgroundColor: '#ffffff',
          border: '1px solid #e2e8f0',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '12px',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        {/* Search Input */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            backgroundColor: '#f8fafc',
            padding: '8px 14px',
            borderRadius: '10px',
            border: '1px solid #cbd5e1',
            flex: '1 1 300px',
            maxWidth: '520px',
          }}
        >
          <Search size={16} color="#64748b" />
          <input
            type="text"
            placeholder="Search by domain name, tool name, or capability..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              width: '100%',
              fontSize: '13.5px',
              color: '#0f172a',
            }}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
            >
              <X size={15} color="#94a3b8" />
            </button>
          )}
        </div>

        {/* Filters Group */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          {/* Status Filters: All | Covered | Gaps */}
          <div
            style={{
              display: 'inline-flex',
              backgroundColor: '#f1f5f9',
              padding: '3px',
              borderRadius: '8px',
              gap: '2px',
            }}
          >
            {(['All', 'Covered', 'Gaps'] as const).map((s) => {
              const count =
                s === 'All' ? stats.total : s === 'Covered' ? stats.coveredCount : stats.gapsCount;
              const isSelected = statusFilter === s;
              return (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: isSelected ? '#ffffff' : 'transparent',
                    color: isSelected ? '#4338ca' : '#475569',
                    fontWeight: isSelected ? 800 : 600,
                    fontSize: '12px',
                    cursor: 'pointer',
                    boxShadow: isSelected ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                  }}
                >
                  <span>
                    {s === 'All' ? 'All Domains' : s === 'Covered' ? 'Covered' : 'Missing / Gaps'}
                  </span>
                  <span
                    style={{
                      fontSize: '10.5px',
                      padding: '1px 5px',
                      borderRadius: '9999px',
                      backgroundColor: isSelected ? '#eef2ff' : '#e2e8f0',
                      color: isSelected ? '#4338ca' : '#64748b',
                    }}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Pricing Filter */}
          <div
            style={{
              display: 'inline-flex',
              backgroundColor: '#f1f5f9',
              padding: '3px',
              borderRadius: '8px',
              gap: '2px',
            }}
          >
            {(['All', 'Free', 'Paid'] as const).map((p) => {
              const isSelected = pricingFilter === p;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPricingFilter(p)}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    border: 'none',
                    backgroundColor: isSelected ? '#ffffff' : 'transparent',
                    color: isSelected ? '#4338ca' : '#64748b',
                    fontWeight: isSelected ? 800 : 600,
                    fontSize: '12px',
                    cursor: 'pointer',
                    boxShadow: isSelected ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                  }}
                >
                  {p === 'All' ? 'All Pricing' : p === 'Free' ? 'Free / Freemium' : 'Paid'}
                </button>
              );
            })}
          </div>

          {/* Active Results Counter */}
          <span style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
            Showing {filteredDomains.length} of {stats.total} domains
          </span>
        </div>
      </Surface>

      {/* =====================================================================
          3. UNIFIED 3-COLUMN RESPONSIVE DOMAIN CARDS GRID
          ===================================================================== */}
      {loading ? (
        <div
          style={{
            padding: '48px 20px',
            textAlign: 'center',
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            border: '1px solid #e2e8f0',
            color: '#64748b',
          }}
        >
          <Compass size={32} color="#6366f1" style={{ margin: '0 auto 10px', display: 'block' }} />
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
            Loading 33 Verified Domain Cards...
          </div>
          <div style={{ fontSize: '13px', color: '#64748b', marginTop: '4px' }}>
            Analyzing domain coverage against your active toolkit.
          </div>
        </div>
      ) : filteredDomains.length === 0 ? (
        <div
          style={{
            padding: '48px 20px',
            textAlign: 'center',
            backgroundColor: '#ffffff',
            borderRadius: '16px',
            border: '1px solid #e2e8f0',
          }}
        >
          <Search size={32} color="#94a3b8" style={{ margin: '0 auto 10px', display: 'block' }} />
          <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a' }}>
            No Domains Match Your Filters
          </div>
          <div
            style={{ fontSize: '13px', color: '#64748b', marginTop: '4px', marginBottom: '16px' }}
          >
            Try adjusting your search query, status filter, or pricing filter.
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('All');
              setPricingFilter('All');
            }}
          >
            Reset All Filters
          </Button>
        </div>
      ) : (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))',
            gap: '18px',
          }}
        >
          {filteredDomains.map((card) => {
            const userToolsInDomain = getDomainUserTools(card);
            const isCovered = userToolsInDomain.length > 0;
            const recommendedTools = getDomainRecommendedTools(card);
            const totalToolsAvailable = card.totalTools || (card.tools || []).length;

            return (
              <div
                key={card.id}
                style={{
                  backgroundColor: '#ffffff',
                  borderRadius: '14px',
                  border: isCovered ? '1px solid #a7f3d0' : '1px solid #fde68a',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: '16px',
                  transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                }}
              >
                {/* Card Top: Icon, Title, Badge, Description */}
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      gap: '10px',
                      marginBottom: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div
                        style={{
                          width: '40px',
                          height: '40px',
                          borderRadius: '10px',
                          backgroundColor: isCovered ? '#ecfdf5' : '#fffbeb',
                          color: isCovered ? '#059669' : '#d97706',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          border: `1px solid ${isCovered ? '#a7f3d0' : '#fde68a'}`,
                        }}
                      >
                        {getDomainIcon(card.icon)}
                      </div>
                      <div>
                        <h3
                          style={{
                            margin: 0,
                            fontSize: '15.5px',
                            fontWeight: 800,
                            color: '#0f172a',
                            lineHeight: 1.25,
                          }}
                        >
                          {card.title}
                        </h3>
                        <span style={{ fontSize: '11px', color: '#64748b' }}>
                          {totalToolsAvailable > 0
                            ? `${totalToolsAvailable} Verified Tools`
                            : 'Ecosystem Category'}
                        </span>
                      </div>
                    </div>

                    {/* Status Badge */}
                    <span
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        padding: '3px 9px',
                        borderRadius: '6px',
                        backgroundColor: isCovered ? '#ecfdf5' : '#fffbeb',
                        color: isCovered ? '#065f46' : '#92400e',
                        border: `1px solid ${isCovered ? '#a7f3d0' : '#fde68a'}`,
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {isCovered ? '✓ Covered' : '⚠ Capability Gap'}
                    </span>
                  </div>

                  <p
                    style={{
                      margin: '0 0 12px 0',
                      fontSize: '12.5px',
                      color: '#475569',
                      lineHeight: 1.45,
                    }}
                  >
                    {card.description}
                  </p>

                  {/* Coverage Details: Existing Tools or Recommended Missing Tools */}
                  <div
                    style={{
                      backgroundColor: isCovered ? '#f0fdf4' : '#fffbeb',
                      borderRadius: '8px',
                      padding: '10px 12px',
                      border: `1px solid ${isCovered ? '#bbf7d0' : '#fef3c7'}`,
                      marginBottom: '12px',
                    }}
                  >
                    <div
                      style={{
                        fontSize: '11px',
                        fontWeight: 800,
                        color: isCovered ? '#166534' : '#92400e',
                        textTransform: 'uppercase',
                        letterSpacing: '0.03em',
                        marginBottom: '6px',
                      }}
                    >
                      {isCovered ? 'Tools in My Toolkit:' : 'Capability Gap & Recommendations:'}
                    </div>

                    {isCovered ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {userToolsInDomain.slice(0, 3).map((ut: any) => (
                          <span
                            key={ut.id}
                            style={{
                              fontSize: '11.5px',
                              fontWeight: 700,
                              backgroundColor: '#ffffff',
                              color: '#15803d',
                              border: '1px solid #86efac',
                              padding: '2px 8px',
                              borderRadius: '6px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Check size={11} color="#15803d" />
                            <span>{ut.name}</span>
                          </span>
                        ))}
                        {userToolsInDomain.length > 3 && (
                          <span
                            style={{
                              fontSize: '11px',
                              color: '#15803d',
                              fontWeight: 600,
                              alignSelf: 'center',
                            }}
                          >
                            +{userToolsInDomain.length - 3} more
                          </span>
                        )}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {recommendedTools.length > 0 ? (
                          recommendedTools.slice(0, 2).map((rec: any) => (
                            <span
                              key={rec.id}
                              style={{
                                fontSize: '11px',
                                fontWeight: 700,
                                backgroundColor: '#ffffff',
                                color: '#b45309',
                                border: '1px solid #fde68a',
                                padding: '2px 8px',
                                borderRadius: '6px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Sparkles size={11} color="#d97706" />
                              <span>{rec.name}</span>
                            </span>
                          ))
                        ) : (
                          <span
                            style={{ fontSize: '11.5px', color: '#92400e', fontStyle: 'italic' }}
                          >
                            Unintegrated ecosystem domain • Explore tools
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Capabilities Tags */}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                    {(card.keyCapabilities || []).slice(0, 3).map((cap, idx) => (
                      <span
                        key={idx}
                        style={{
                          fontSize: '11px',
                          color: '#64748b',
                          backgroundColor: '#f8fafc',
                          border: '1px solid #e2e8f0',
                          padding: '2px 7px',
                          borderRadius: '5px',
                        }}
                      >
                        {cap}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Card Bottom: Primary Action is "View Toolkit" */}
                <div
                  style={{
                    paddingTop: '12px',
                    borderTop: '1px solid #f1f5f9',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <span style={{ fontSize: '11.5px', color: '#64748b' }}>
                    {totalToolsAvailable} tools available
                  </span>

                  <button
                    type="button"
                    onClick={() => setSelectedViewDomain(card)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '8px 16px',
                      borderRadius: '8px',
                      border: 'none',
                      backgroundColor: '#6366f1',
                      color: '#ffffff',
                      fontSize: '12.5px',
                      fontWeight: 700,
                      cursor: 'pointer',
                      boxShadow: '0 1px 3px rgba(99, 102, 241, 0.25)',
                      transition: 'background-color 0.15s ease',
                    }}
                  >
                    <span>View Toolkit</span>
                    <ArrowRight size={13} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* =====================================================================
          4. VIEW TOOLKIT: DEDICATED DOMAIN TOOL COLLECTION MODAL
          ===================================================================== */}
      {selectedViewDomain && (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99999,
            backgroundColor: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '20px',
          }}
          onClick={() => setSelectedViewDomain(null)}
        >
          <div
            style={{
              backgroundColor: '#ffffff',
              borderRadius: '16px',
              maxWidth: '820px',
              width: '100%',
              maxHeight: '88vh',
              display: 'flex',
              flexDirection: 'column',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.25)',
              overflow: 'hidden',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div
              style={{
                padding: '20px 24px',
                borderBottom: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: '14px',
                backgroundColor: '#f8fafc',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div
                  style={{
                    width: '44px',
                    height: '44px',
                    borderRadius: '12px',
                    backgroundColor: '#eef2ff',
                    color: '#4f46e5',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                    border: '1px solid #e0e7ff',
                  }}
                >
                  {getDomainIcon(selectedViewDomain.icon)}
                </div>
                <div>
                  <div
                    style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}
                  >
                    <h2 style={{ margin: 0, fontSize: '18px', fontWeight: 800, color: '#0f172a' }}>
                      {selectedViewDomain.title}
                    </h2>
                    {getDomainUserTools(selectedViewDomain).length > 0 ? (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 800,
                          backgroundColor: '#ecfdf5',
                          color: '#065f46',
                          border: '1px solid #a7f3d0',
                          padding: '2px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        ✓ Covered ({getDomainUserTools(selectedViewDomain).length} in My Toolkit)
                      </span>
                    ) : (
                      <span
                        style={{
                          fontSize: '11px',
                          fontWeight: 800,
                          backgroundColor: '#fffbeb',
                          color: '#92400e',
                          border: '1px solid #fde68a',
                          padding: '2px 8px',
                          borderRadius: '6px',
                        }}
                      >
                        ⚠ Capability Gap
                      </span>
                    )}
                  </div>
                  <p style={{ margin: '3px 0 0', fontSize: '13px', color: '#64748b' }}>
                    {selectedViewDomain.description}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSelectedViewDomain(null)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#64748b',
                  cursor: 'pointer',
                  padding: '4px',
                  borderRadius: '6px',
                }}
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body: Subdomains & Tools List */}
            <div
              style={{
                padding: '20px 24px',
                overflowY: 'auto',
                display: 'flex',
                flexDirection: 'column',
                gap: '16px',
              }}
            >
              {/* Domain Capabilities & Subdomains Overview */}
              <div
                style={{
                  backgroundColor: '#f8fafc',
                  borderRadius: '10px',
                  padding: '12px 16px',
                  border: '1px solid #e2e8f0',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div
                  style={{
                    fontSize: '11px',
                    fontWeight: 800,
                    color: '#64748b',
                    textTransform: 'uppercase',
                  }}
                >
                  Core Capabilities & Subdomains
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {(selectedViewDomain.keyCapabilities || []).map((cap, i) => (
                    <span
                      key={i}
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 600,
                        backgroundColor: '#ffffff',
                        color: '#475569',
                        border: '1px solid #cbd5e1',
                        padding: '2px 8px',
                        borderRadius: '6px',
                      }}
                    >
                      {cap}
                    </span>
                  ))}
                  {(selectedViewDomain.subdomains || []).map((sub, i) => (
                    <span
                      key={`sub-${i}`}
                      style={{
                        fontSize: '11.5px',
                        backgroundColor: '#eef2ff',
                        color: '#4338ca',
                        border: '1px solid #e0e7ff',
                        padding: '2px 8px',
                        borderRadius: '6px',
                      }}
                    >
                      {sub}
                    </span>
                  ))}
                </div>
              </div>

              {/* Tools List Heading */}
              <div
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
              >
                <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 800, color: '#0f172a' }}>
                  Domain Tools Collection ({(selectedViewDomain.tools || []).length})
                </h3>
                <span style={{ fontSize: '12px', color: '#64748b' }}>
                  Explore verified AI tools mapped to this domain
                </span>
              </div>

              {/* Tools Collection Cards */}
              {!selectedViewDomain.tools || selectedViewDomain.tools.length === 0 ? (
                <div
                  style={{
                    padding: '36px 20px',
                    textAlign: 'center',
                    backgroundColor: '#f8fafc',
                    borderRadius: '12px',
                    border: '1px dashed #cbd5e1',
                  }}
                >
                  <Info
                    size={24}
                    color="#64748b"
                    style={{ margin: '0 auto 8px', display: 'block' }}
                  />
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#0f172a' }}>
                    No Registered Tools for this Domain Yet
                  </div>
                  <div
                    style={{
                      fontSize: '12.5px',
                      color: '#64748b',
                      maxWidth: '440px',
                      margin: '4px auto 0',
                    }}
                  >
                    This ecosystem domain represents an emerging capability area. You can suggest a
                    tool or explore adjacent domains to cover relevant workflows.
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {selectedViewDomain.tools.map((tool) => {
                    const isInToolkit = userToolIds.includes(tool.id);
                    const isConfirmed = confirmedToolIds.includes(tool.id);

                    return (
                      <div
                        key={tool.id}
                        style={{
                          backgroundColor: '#ffffff',
                          borderRadius: '12px',
                          border: isInToolkit ? '1px solid #a7f3d0' : '1px solid #e2e8f0',
                          padding: '16px 18px',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '10px',
                          boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            flexWrap: 'wrap',
                            gap: '10px',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                              <h4
                                style={{
                                  margin: 0,
                                  fontSize: '15px',
                                  fontWeight: 800,
                                  color: '#0f172a',
                                }}
                              >
                                {tool.name}
                              </h4>
                              <span style={{ fontSize: '12px', color: '#64748b' }}>
                                By {tool.provider}
                              </span>
                              {isInToolkit && (
                                <span
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    backgroundColor: '#ecfdf5',
                                    color: '#065f46',
                                    border: '1px solid #a7f3d0',
                                    padding: '2px 7px',
                                    borderRadius: '5px',
                                  }}
                                >
                                  ✓ In My Toolkit
                                </span>
                              )}
                            </div>
                            <p
                              style={{
                                margin: '4px 0 0',
                                fontSize: '13px',
                                color: '#475569',
                                lineHeight: 1.45,
                              }}
                            >
                              {tool.description}
                            </p>
                          </div>

                          {/* Pricing Badge */}
                          <span
                            style={{
                              fontSize: '11px',
                              fontWeight: 700,
                              padding: '3px 8px',
                              borderRadius: '6px',
                              backgroundColor: tool.freeTierAvailable ? '#ecfeff' : '#fef3c7',
                              color: tool.freeTierAvailable ? '#0891b2' : '#b45309',
                              border: `1px solid ${tool.freeTierAvailable ? '#a5f3fc' : '#fde68a'}`,
                            }}
                          >
                            {tool.pricingSummary ||
                              (tool.freeTierAvailable ? 'Free Tier Available' : tool.pricingType)}
                          </span>
                        </div>

                        {/* Capabilities Pills */}
                        {tool.capabilities && tool.capabilities.length > 0 && (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '5px' }}>
                            {tool.capabilities.map((cap, i) => (
                              <span
                                key={i}
                                style={{
                                  fontSize: '11px',
                                  color: '#64748b',
                                  backgroundColor: '#f8fafc',
                                  border: '1px solid #e2e8f0',
                                  padding: '1px 6px',
                                  borderRadius: '4px',
                                }}
                              >
                                {cap}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Actions Row */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingTop: '8px',
                            borderTop: '1px solid #f1f5f9',
                            flexWrap: 'wrap',
                            gap: '8px',
                          }}
                        >
                          <div>
                            {sanitizeExternalNavigationUrl(tool.officialWebsite) && (
                              <a
                                href={sanitizeExternalNavigationUrl(tool.officialWebsite)!}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  color: '#4f46e5',
                                  textDecoration: 'none',
                                }}
                              >
                                <span>Official Website</span>
                                <ExternalLink size={12} />
                              </a>
                            )}
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            {onOpenToolDetail && (
                              <button
                                type="button"
                                onClick={() => onOpenToolDetail(tool)}
                                style={{
                                  padding: '6px 12px',
                                  borderRadius: '6px',
                                  border: '1px solid #cbd5e1',
                                  backgroundColor: '#ffffff',
                                  color: '#475569',
                                  fontSize: '12px',
                                  fontWeight: 600,
                                  cursor: 'pointer',
                                }}
                              >
                                Details & Evidence
                              </button>
                            )}

                            {isInToolkit ? (
                              isConfirmed ? (
                                <span
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                    fontSize: '12px',
                                    color: '#059669',
                                    fontWeight: 700,
                                    padding: '6px 10px',
                                  }}
                                >
                                  <CheckCircle2 size={13} color="#059669" />
                                  <span>Usage Confirmed</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenConfirmation({ id: tool.id, name: tool.name })
                                  }
                                  style={{
                                    padding: '6px 12px',
                                    borderRadius: '6px',
                                    border: '1px solid #cbd5e1',
                                    backgroundColor: '#ffffff',
                                    color: '#059669',
                                    fontSize: '12px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  Confirm Usage
                                </button>
                              )
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  onAddTool({
                                    id: tool.id,
                                    name: tool.name,
                                    category: selectedViewDomain.category,
                                  })
                                }
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  padding: '6px 14px',
                                  borderRadius: '6px',
                                  border: 'none',
                                  backgroundColor: '#0f172a',
                                  color: '#ffffff',
                                  fontSize: '12px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                }}
                              >
                                <Plus size={13} />
                                <span>Add to Toolkit</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div
              style={{
                padding: '14px 24px',
                borderTop: '1px solid #e2e8f0',
                display: 'flex',
                justifyContent: 'flex-end',
                backgroundColor: '#f8fafc',
              }}
            >
              <button
                type="button"
                onClick={() => setSelectedViewDomain(null)}
                style={{
                  padding: '8px 18px',
                  borderRadius: '8px',
                  border: '1px solid #cbd5e1',
                  backgroundColor: '#ffffff',
                  color: '#475569',
                  fontSize: '13px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
