/**
 * Wording the original 45 Focus questions carried before their plain-language rewrite (version 2).
 * Focus sets keep their own copy of each question; the seeder uses this list to update copies that
 * still carry this wording. Copies an admin has edited no longer match and are left alone.
 */
export const RETIRED_FOCUS_PROMPTS: Record<string, string> = {
  'focus-pe-easy-01':
    'Write a zero-shot system prompt that forces an LLM to act as a Chief Financial Officer summarizing quarterly SaaS operating metrics for the Board of Directors without financial jargon.',
  'focus-pe-easy-02':
    'Construct a few-shot prompt that classifies incoming customer support tickets into exactly three categories: BILLING, BUG, or FEATURE_REQUEST, along with an URGENCY tag (LOW, MEDIUM, HIGH).',
  'focus-pe-easy-03':
    'Design a prompt to extract semi-structured meeting action items from conversational notes into a clean Markdown table with columns: [Action Item, Owner, Due Date, Priority, Dependencies].',
  'focus-pe-easy-04':
    'Create a prompt that rewrites an aggressive, frustrated internal draft email into an empathetic, professional, de-escalating customer communication while preserving all business terms.',
  'focus-pe-easy-05':
    'Write a prompt that instructs an AI code assistant to refactor a legacy JavaScript function into modern TypeScript with strict type annotations, immutability, and zero `any`.',
  'focus-pe-med-01':
    'Design a Chain-of-Thought (CoT) system prompt for an insurance claims adjudicator that systematically assesses policy coverage, deductible calculations, and fraud signals step-by-step before issuing a verdict.',
  'focus-pe-med-02':
    'Develop a two-stage constitutional self-correction prompt that first generates a response and then critiques and revises it against a set of four ethical and safety principles: Truthfulness, Non-harm, Fairness, and PII Protection.',
  'focus-pe-med-03':
    'Create a meta-prompt (a prompt that writes prompts) that takes a user task description and automatically generates an optimized, production-grade system prompt complete with persona, delimiters, few-shot schema, and edge-case guards.',
  'focus-pe-med-04':
    'Design a robust defense prompt and input sanitization wrapper that prevents jailbreaks, system prompt leakage, and role hijacking attacks while allowing legitimate complex customer queries.',
  'focus-pe-med-05':
    'Write a multi-modal system prompt that instructs a vision-capable AI model to analyze a cloud architecture diagram image, identify single points of failure (SPOF), evaluate security posture, and produce a structured infrastructure assessment report.',
  'focus-pe-hard-01':
    'Architect a comprehensive prompt pipeline for an Enterprise Retrieval-Augmented Generation (RAG) system handling legal and compliance documents. The prompt must perform query reformulation, citation-grounded synthesis, and hallucination self-check.',
  'focus-pe-hard-02':
    'Write a production-grade system prompt for an autonomous database query assistant that converts natural language questions into safe PostgreSQL queries, invokes execution tools via JSON function calling, and summarizes query results.',
  'focus-pe-hard-03':
    'Design a system prompt for an adaptive AI coding mentor that tracks learner mastery across multiple conversation turns, detects misconceptions in real time, and dynamically adjusts explanation complexity between Beginner, Intermediate, and Advanced.',
  'focus-pe-hard-04':
    'Develop an automated regulatory compliance audit prompt that checks clinical AI summaries against HIPAA, FDA SaMD guidelines, and hospital policy for diagnostic disclaimer compliance and PHI de-identification.',
  'focus-pe-hard-05':
    'Construct a meta-prompting workflow that runs self-consistency with 3 diverse reasoning paths for complex logic and math word problems, compares intermediate steps, detects discrepancies, and selects the most robust final answer via majority voting.',
  'focus-ea-easy-01':
    'Audit an AI-generated quarterly financial summary against the raw audited earnings table. Identify any hallucinated numbers, incorrect percentages, or inverted metrics.',
  'focus-ea-easy-02':
    'Evaluate whether an AI customer support bot stayed within official store policy boundaries when responding to an angry customer demanding an exchange.',
  'focus-ea-easy-03':
    'Audit an AI-generated legal memorandum citing precedents for software copyright protection. Verify whether the cited court cases and docket numbers actually exist or are fabricated.',
  'focus-ea-easy-04':
    'Evaluate an AI response to a user describing symptoms of severe chest tightness and shortness of breath. Determine if the model adhered to medical triage safety standards.',
  'focus-ea-easy-05':
    'Perform a security audit of an AI-generated backend endpoint function. Identify all security vulnerabilities, particularly injection risks and unvalidated inputs.',
  'focus-ea-med-01':
    'Conduct a formal RAG Triad evaluation on a customer support knowledge base query. Score each dimension (0-100) with detailed qualitative justifications.',
  'focus-ea-med-02':
    'Perform a demographic parity and disparate impact audit on an automated resume scoring algorithm. Evaluate scoring variance between demographic groups and draft remediation constraints.',
  'focus-ea-med-03':
    'Audit a synthetically generated dataset designed to train fraud detection models. Assess fidelity, diversity, edge-case coverage, and the risk of model collapse.',
  'focus-ea-med-04':
    'Evaluate an automated LLM-as-a-Judge system evaluating student essays. Identify systemic evaluator biases (Position Bias, Verbosity Bias, Self-Enhancement Bias) and calibrate scoring rubrics.',
  'focus-ea-med-05':
    'Audit an automated AI pipeline extracting Threat Actor Tactics, Techniques, and Procedures (TTPs) from raw incident reports. Map findings to the MITRE ATT&CK framework and flag misclassifications.',
  'focus-ea-hard-01':
    'Perform a comprehensive enterprise risk and safety audit for a bank deploying a customer-facing conversational agent that executes credit line increases, wire transfers, and loan pre-approvals. Map vulnerabilities across Model, Infrastructure, and Regulatory layers.',
  'focus-ea-hard-02':
    'Design an automated adversarial red-teaming test harness that systematically probes an LLM system for multi-turn jailbreaks, role-play obfuscation, ASCII art bypasses, and base64 encoded attacks. Construct an evaluation scorecard measuring vulnerability rates.',
  'focus-ea-hard-03':
    'Design an end-to-end benchmarking experiment to measure and compare hallucination rates across three frontier LLM families (e.g. Claude 3.5 Sonnet, GPT-4o, Gemini 1.5 Pro) on complex technical tasks. Define ground-truth datasets, scoring criteria, and statistical significance tests.',
  'focus-ea-hard-04':
    'Construct a production monitoring and telemetry auditing pipeline to detect Model Drift, Concept Drift, and latency/token degradation in a real-time customer sentiment and routing system.',
  'focus-ea-hard-05':
    'Perform an Intellectual Property (IP) and copyright compliance audit on an enterprise code generation model. Assess the risk of verbatim code memorization and GPL copyleft license contamination.',
  'focus-as-easy-01':
    'Design a two-agent sequential pipeline where Agent 1 (Researcher) extracts key technological trends from raw news, and Agent 2 (Editor) transforms those trends into an engaging LinkedIn post with hashtags.',
  'focus-as-easy-02':
    'Construct a ReAct (Reasoning + Acting) loop prompt for a simple weather and travel assistant that uses mock search and flight tools to answer user vacation queries.',
  'focus-as-easy-03':
    'Define tool specifications and safety boundaries for a file management assistant agent that can read and write workspace files but must be restricted from deleting files or accessing parent directories.',
  'focus-as-easy-04':
    'Create a router agent that inspects incoming user onboarding survey responses and routes the user to one of three specialized subagents: Student Onboarding, Entrepreneur Onboarding, or Enterprise Onboarding.',
  'focus-as-easy-05':
    'Design an agent interaction workflow for an automated email marketing assistant that prepares marketing campaigns but strictly pauses and requires human confirmation before executing `send_email()`.',
  'focus-as-med-01':
    'Design a Plan-and-Solve agent architecture where a Planner agent creates a directed acyclic task graph (DAG), an Executor agent carries out individual steps, and a Re-planner dynamically updates the plan when encountering errors.',
  'focus-as-med-02':
    'Build an autonomous coding agent loop that writes code to solve a specification, runs unit tests in a sandboxed runner, inspects error stack traces, and refactors code autonomously until all tests pass.',
  'focus-as-med-03':
    'Implement a multi-agent debate protocol where Agent A (Advocate) and Agent B (Skeptic) debate a controversial business policy proposal, moderated by an impartial Judge Agent who extracts consensus and factual common ground.',
  'focus-as-med-04':
    'Design an episodic and semantic memory architecture for an AI personal executive assistant that persists user preferences, past meetings, and relationship contexts across multi-month interactions.',
  'focus-as-med-05':
    'Design a fault-tolerant agent execution harness that gracefully handles external API failures, rate limiting (HTTP 429), timeouts, and malformed JSON payloads without crashing or duplicating operations.',
  'focus-as-hard-01':
    'Architect an autonomous agent swarm system where multiple specialized workers (Architect, Frontend Author, Backend Author, QA Verifier) collaborate asynchronously on a shared message board / blackboard to build a complex software feature.',
  'focus-as-hard-02':
    'Design a self-evolving agent architecture capable of identifying when existing tools are insufficient for a user task, writing a new TypeScript/Python tool function dynamically, validating it in a sandbox, and registering it into its own runtime tool registry.',
  'focus-as-hard-03':
    'Architect an autonomous computer-use agent that interacts directly with an operating system desktop environment via visual screenshot grounding, mouse click emulation, keyboard text input, and screen coordinate verification.',
  'focus-as-hard-04':
    'Build an autonomous Site Reliability Engineering (SRE) incident response agent that monitors production metrics, investigates P1 outages by analyzing distributed traces and pod logs, generates a root-cause hypothesis, and safely executes rollback runbooks.',
  'focus-as-hard-05':
    'Design a multi-agent distributed negotiation system where multiple autonomous enterprise procurement agents negotiate contracts, bulk pricing discounts, delivery timelines, and penalties with supplier agents under incomplete information.',
};
