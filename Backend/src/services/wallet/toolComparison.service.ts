import { AITool, RequirementToolComparison, ComparisonCriterion } from '../../types';
import { ToolCatalogService } from './toolCatalog.service';

/**
 * Tool Comparison Service — Requirement-First Dynamic Tool Comparison Engine
 * Evaluates 2–4 selected tools against a specific user requirement or domain task.
 * Dynamically selects comparison criteria tailored to the domain (Research, Coding, Video, Data, Presentation, etc.).
 * Delivers neutral synthesis, scenario suitability, trade-off analysis, and pricing comparison.
 */
export class ToolComparisonService {
  public static compareToolsForRequirement(
    toolIds: string[],
    userRequirement?: string
  ): RequirementToolComparison {
    const catalog = ToolCatalogService.getCatalog();
    const selectedTools: AITool[] = [];

    for (const id of toolIds) {
      const tool = catalog.find((t) => t.id === id || t.id.toLowerCase() === id.toLowerCase());
      if (tool) selectedTools.push(tool);
    }

    if (selectedTools.length === 0) {
      throw new Error('No valid tools provided for comparison.');
    }

    const primaryCategory = selectedTools[0].category;
    const taskDomain = selectedTools[0].domains[0] || 'General AI Workflows';

    const criteria = this.generate10DimensionCriteria(selectedTools);

    const fitAnalysis: RequirementToolComparison['fitAnalysis'] = {};
    for (const tool of selectedTools) {
      fitAnalysis[tool.id] = {
        whyItFits: `Provides ${tool.capabilities.slice(0, 2).join(' and ')} tailored for ${tool.category} tasks.`,
        bestSuitedScenario:
          tool.useCases[0] || `Ideal for ${tool.relevantRoles?.join(' or ') || 'professionals'}.`,
        keyTradeoff: tool.limitations[0] || `Requires ${tool.pricingDetails.summary}.`,
      };
    }

    const toolNames = selectedTools.map((t) => t.name).join(', ');
    const overallSynthesis = userRequirement
      ? `For your task ("${userRequirement}"), ${selectedTools[0].name} provides strong ${selectedTools[0].capabilities[0] || 'capabilities'}, while ${selectedTools[1]?.name || 'alternative tools'} offer distinct trade-offs in ${selectedTools[1]?.strengths[0] || 'features'}. Choose based on whether your priority is ${selectedTools[0].strengths[0]} or ${selectedTools[1]?.strengths[0] || 'flexibility'}.`
      : `Comparing ${toolNames}: Each tool excels in specific sub-workflows. Review the dynamic criteria below to select the option best aligned with your needs.`;

    return {
      userRequirement,
      taskDomain,
      tools: selectedTools,
      comparisonCriteria: criteria,
      fitAnalysis,
      overallSynthesis,
    };
  }

  /**
   * Generates a comprehensive 10-dimension evaluation matrix for the compared tools.
   */
  private static generate10DimensionCriteria(tools: AITool[]): ComparisonCriterion[] {
    return [
      {
        criterion: '1. Primary Capability',
        importance: 'High',
        evaluations: this.evalMap(
          tools,
          (t) => t.capabilities.slice(0, 3).join(', ') || t.category
        ),
      },
      {
        criterion: '2. Model Architecture & Reasoning Engine',
        importance: 'High',
        evaluations: this.evalMap(
          tools,
          (t) => t.modelInformation || `${t.provider} Proprietary Foundation Model`
        ),
      },
      {
        criterion: '3. Context Window & Token Limits',
        importance: 'High',
        evaluations: this.evalMap(tools, (t) => {
          const name = t.name.toLowerCase();
          if (name.includes('gemini')) return 'Up to 2,000,000 tokens (Industry Leader)';
          if (name.includes('claude')) return '200,000 tokens (Extensive document parsing)';
          if (name.includes('gpt') || name.includes('chatgpt')) return '128,000 tokens';
          if (name.includes('perplexity')) return 'Standard Web Context (~32k tokens)';
          return 'Standard Context Window (32k - 128k tokens)';
        }),
      },
      {
        criterion: '4. Code Generation & Execution',
        importance: 'High',
        evaluations: this.evalMap(tools, (t) => {
          const cap = t.capabilities.map((c) => c.toLowerCase()).join(' ');
          if (cap.includes('sandbox') || cap.includes('python'))
            return 'Sandboxed Code Execution + Syntax Validation';
          if (cap.includes('code') || cap.includes('ide') || t.category === 'Agentic Coding')
            return 'Advanced Code Generation & Refactoring';
          return 'Basic Code Snippet Generation';
        }),
      },
      {
        criterion: '5. Real-Time Web Search & Grounding',
        importance: 'High',
        evaluations: this.evalMap(tools, (t) => {
          const name = t.name.toLowerCase();
          if (name.includes('perplexity')) return 'Native live search with inline URLs & citations';
          if (name.includes('gemini') || name.includes('google'))
            return 'Google Search Grounding enabled';
          if (name.includes('chatgpt')) return 'Bing Web Browsing enabled';
          return 'Knowledge cutoff based (No live web search by default)';
        }),
      },
      {
        criterion: '6. Multimodal Support (Vision, Audio, Files)',
        importance: 'Medium',
        evaluations: this.evalMap(tools, (t) => {
          const cap = t.capabilities.map((c) => c.toLowerCase()).join(' ');
          if (cap.includes('multimodal') || cap.includes('vision') || cap.includes('audio')) {
            return 'Full Multimodal: Text, Images, PDFs, Audio';
          }
          if (cap.includes('pdf') || cap.includes('file')) return 'File & PDF Upload supported';
          return 'Text & Markdown input/output';
        }),
      },
      {
        criterion: '7. Pricing & Free Tier Limits',
        importance: 'High',
        evaluations: this.evalMap(
          tools,
          (t) => `${t.pricingDetails.type}: ${t.pricingDetails.summary}`
        ),
      },
      {
        criterion: '8. API & Ecosystem Integrations',
        importance: 'Medium',
        evaluations: this.evalMap(tools, (t) => {
          if (t.supportedPlatforms && t.supportedPlatforms.length > 0) {
            return t.supportedPlatforms.join(', ');
          }
          return 'Web App, REST API, IDE Extensions';
        }),
      },
      {
        criterion: '9. Data Privacy & Enterprise Security',
        importance: 'High',
        evaluations: this.evalMap(tools, (t) => {
          const desc = `${t.description} ${t.strengths.join(' ')}`.toLowerCase();
          if (desc.includes('soc2') || desc.includes('hipaa') || desc.includes('enterprise')) {
            return 'SOC2 Type II / Enterprise Data Non-Training Policy';
          }
          return 'Standard Consumer Data Policy (Opt-out available)';
        }),
      },
      {
        criterion: '10. Best Suited Learning Scenarios',
        importance: 'High',
        evaluations: this.evalMap(
          tools,
          (t) => t.useCases[0] || `Ideal for ${t.category} workflows in AIIMS.`
        ),
      },
    ];
  }

  private static evalMap(tools: AITool[], fn: (t: AITool) => string): Record<string, string> {
    const res: Record<string, string> = {};
    for (const t of tools) {
      res[t.id] = fn(t);
    }
    return res;
  }
}
