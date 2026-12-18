/**
 * Use cases, strengths, limitations and tags for imported market tools whose records arrived
 * without them. Each field is applied only where it is still empty, so admin edits are kept.
 */
export interface ToolDetails {
  useCases: string[];
  strengths: string[];
  limitations: string[];
  tags: string[];
}

const details = (
  useCases: string[],
  strengths: string[],
  limitations: string[],
  tags: string[]
): ToolDetails => ({ useCases, strengths, limitations, tags });

export const TOOL_DETAILS_BACKFILL: Record<string, ToolDetails> = {
  'tool-huggingchat': details(
    ['Comparing open models on the same prompt', 'General questions and drafting'],
    ['Gives access to several open-weights models', 'Good for learning how models differ'],
    ['Answers can be wrong and need checking', 'Available models change over time'],
    ['chat', 'open-models', 'hugging-face']
  ),
  'tool-fireflies': details(
    ['Transcribing online meetings', 'Collecting action items', 'Sending call notes to a CRM'],
    ['Joins calls automatically', 'Makes past meetings searchable'],
    ['Needs the consent of participants', 'Accuracy falls with noise and overlapping speech'],
    ['meetings', 'transcription', 'crm']
  ),
  'tool-kling': details(
    ['Short clips from a text description', 'Storyboards and visual concepts'],
    ['Convincing motion', 'Short continuous scenes at 1080p'],
    ['Clips are short', 'Details can change between frames, so several attempts may be needed'],
    ['video', 'text-to-video', 'animation']
  ),
  'tool-deepseek': details(
    ['Working through maths and logic problems', 'Writing and explaining code'],
    ['Strong reasoning at low cost', 'Open weights allow self-hosting'],
    [
      'Check data handling rules before entering sensitive information',
      'Answers still need checking',
    ],
    ['reasoning', 'coding', 'open-models']
  ),
  'tool-capcut': details(
    [
      'Adding subtitles to videos',
      'Editing short videos for social media',
      'Turning a script into a video',
    ],
    ['Easy for beginners', 'Automatic subtitles and many templates'],
    ['Some features need a paid plan', 'Automatic subtitles need proofreading'],
    ['video-editing', 'subtitles', 'social-media']
  ),
  'tool-casetext-cocounsel': details(
    ['Legal research', 'Reviewing large sets of documents', 'Preparing questions for depositions'],
    ['Built for legal work', 'Draws on Thomson Reuters legal content'],
    ['Paid product for professionals', 'A qualified lawyer must check the results'],
    ['legal', 'research', 'document-review']
  ),
  'tool-openlaw': details(
    ['Generating agreements from templates', 'Automating contract steps'],
    ['Open source', 'Links legal text with automated steps'],
    ['Needs technical set-up', 'Templates need review for local law'],
    ['legal', 'contracts', 'open-source']
  ),
  'tool-hex': details(
    ['Analysing data with SQL and Python together', 'Sharing results as an interactive app'],
    ['SQL, Python and charts in one place', 'Teams can work in the same notebook'],
    ['Works best with some SQL or Python knowledge', 'AI-written queries need checking'],
    ['data-analysis', 'sql', 'python', 'notebooks']
  ),
  'tool-paperpal': details(
    ['Polishing a research paper', 'Checking academic tone and grammar', 'Pre-submission checks'],
    ['Trained on academic writing', 'Suggestions fit scholarly style'],
    ['Does not replace peer review', 'Follow the AI rules of your journal or institution'],
    ['academic-writing', 'grammar', 'research']
  ),
  'tool-adobe-firefly': details(
    [
      'Creating images for marketing',
      'Adding or extending parts of a photo',
      'Quick design variations',
    ],
    ['Built into Photoshop and Illustrator', 'Trained on licensed and public domain content'],
    ['Use is limited by credits', 'Full workflow needs Adobe applications'],
    ['images', 'design', 'adobe']
  ),
  'tool-tome': details(
    ['Turning notes into a presentation', 'Drafting a visual story'],
    ['Fast first draft', 'Text and images in one step'],
    [
      'Check that presentations are still offered, because the product has changed direction',
      'Drafts need editing',
    ],
    ['presentations', 'storytelling']
  ),
  'tool-aider': details(
    [
      'Changing several files from the terminal',
      'Refactoring with Git history',
      'Writing tests for existing code',
    ],
    ['Works with local Git repositories', 'Works with many different models'],
    ['Needs comfort with the command line', 'Model use is billed separately by the provider'],
    ['coding', 'terminal', 'git', 'open-source']
  ),
  'tool-recraft': details(
    ['Creating icons and illustrations', 'Building a consistent set of brand images'],
    ['Exports editable SVG files', 'Keeps one style across several images'],
    ['Complex vector files may need tidying', 'Check the usage rights of your plan'],
    ['vector', 'icons', 'branding', 'design']
  ),
  'tool-elicit': details(
    ['Finding papers for a literature review', 'Collecting details from many papers in a table'],
    ['Searches a very large set of papers', 'Compares methods and results side by side'],
    ['Extracted details must be checked in the paper', 'Coverage differs between subjects'],
    ['research', 'literature-review', 'papers']
  ),
  'tool-n8n': details(
    [
      'Connecting applications',
      'Automating repeated office tasks',
      'Building AI workflows with your own data',
    ],
    ['Can be self-hosted', 'Allows custom JavaScript and Python'],
    ['Self-hosting needs maintenance', 'Harder to learn than simple connectors'],
    ['automation', 'workflows', 'self-hosted']
  ),
  'tool-suno': details(
    ['Creating a song from a description', 'Background music for a project'],
    ['Produces complete songs with vocals', 'No musical training needed'],
    ['Commercial use depends on the plan', 'Limited control over fine details'],
    ['music', 'audio', 'songwriting']
  ),
  'tool-udio': details(
    ['Trying out musical ideas', 'Extending a piece of music'],
    ['High-quality vocals', 'Covers many genres'],
    ['Check the rules for downloads and commercial use', 'Results vary between attempts'],
    ['music', 'audio', 'vocals']
  ),
  'tool-spellbook': details(
    ['Drafting contract clauses', 'Finding missing terms', 'Reviewing a contract in Word'],
    ['Works inside Microsoft Word', 'Suggests alternative wording'],
    ['Made for legal professionals', 'A lawyer must check every suggestion'],
    ['legal', 'contracts', 'microsoft-word']
  ),
  'tool-fathom': details(
    ['Recording and transcribing calls', 'Sharing a summary after a meeting'],
    ['Free plan for individuals', 'Summaries are ready soon after the call'],
    ['Needs the consent of participants', 'Team features need a paid plan'],
    ['meetings', 'recording', 'summaries']
  ),
  'tool-glass-health': details(
    ['Studying differential diagnosis', 'Drafting a care plan for review'],
    ['Built for clinicians and medical students', 'Keeps notes and reasoning together'],
    [
      'Never replaces clinical judgement',
      'Do not enter data that identifies a patient without approval',
    ],
    ['medical', 'clinical', 'education']
  ),
  'tool-postwise': details(
    ['Drafting posts and threads', 'Scheduling social media posts'],
    ['Writing and scheduling in one place', 'Quick variations of an idea'],
    ['Posts can sound generic without editing', 'Covers only a few networks'],
    ['social-media', 'writing', 'scheduling']
  ),
  'tool-cody': details(
    [
      'Understanding an unfamiliar codebase',
      'Searching across repositories',
      'Explaining and writing code',
    ],
    ['Strong search across many repositories', 'Choice of models'],
    ['Aimed mainly at companies, so check the current plans', 'Suggestions need code review'],
    ['coding', 'code-search', 'enterprise']
  ),
  'tool-otter-ai': details(
    ['Live notes in meetings and lectures', 'Finding what was said later'],
    ['Live transcription', 'Adds slides to the notes'],
    [
      'Supports a limited number of languages',
      'The free plan limits minutes, and consent is needed',
    ],
    ['meetings', 'transcription', 'notes']
  ),
  'tool-nabla': details(
    ['Drafting notes from a consultation', 'Reducing paperwork for clinicians'],
    ['Made for clinical notes', 'States that it does not store patient audio'],
    [
      'The clinician must check every note',
      'Needs patient consent and approval by the organisation',
    ],
    ['medical', 'clinical-notes', 'transcription']
  ),
  'tool-surfer-seo': details(
    ['Improving an article for search', 'Planning keywords and headings'],
    ['Guidance while you write', 'Based on pages that rank now'],
    ['Good scores do not guarantee rankings', 'Following it too closely can make text unnatural'],
    ['seo', 'content', 'marketing']
  ),
  'tool-whisper': details(
    ['Transcribing recordings', 'Creating subtitles', 'Translating speech into English'],
    ['Supports many languages', 'Open source and can run offline'],
    ['May invent text during silence or noise', 'Large models run slowly without a graphics card'],
    ['speech-to-text', 'transcription', 'open-source']
  ),
  'tool-consensus': details(
    ['Finding what studies say about a question', 'Collecting sources for an essay'],
    ['Answers link to published studies', 'Shows whether studies agree'],
    ['A summary can hide weak studies', 'Best for questions that research can answer'],
    ['research', 'papers', 'citations']
  ),
  'tool-fish-audio': details(
    ['Voice-over for videos', 'Speech in an application'],
    ['Low delay', 'Can copy a voice from a short sample'],
    ['Clone a voice only with the permission of the person', 'Quality depends on the sample'],
    ['voice', 'text-to-speech', 'audio']
  ),
  'tool-zapier-ai': details(
    [
      'Connecting applications without code',
      'Moving form data into a spreadsheet',
      'Automatic notifications',
    ],
    ['Connects thousands of applications', 'No programming needed'],
    ['Costs rise with the number of tasks', 'Complex logic is harder to build'],
    ['automation', 'no-code', 'integrations']
  ),
  'tool-storm': details(
    ['Getting an overview of a new topic', 'Preparing an outline with sources'],
    ['Looks at a topic from several points of view', 'Open source, with cited sources'],
    ['Reports need fact-checking', 'A research project without commercial support'],
    ['research', 'reports', 'open-source']
  ),
  'tool-beautiful-ai': details(
    ['Making a business presentation', 'Keeping slides consistent'],
    ['The layout adjusts by itself', 'Good results without design skills'],
    ['Less freedom than classic slide software', 'Needs a paid plan after the trial'],
    ['presentations', 'slides', 'design']
  ),
  'tool-hubspot-breeze': details(
    ['Drafting customer emails', 'Researching sales prospects', 'Summarising customer records'],
    ['Uses the data already in HubSpot', 'Covers marketing, sales and service'],
    ['Only useful inside HubSpot', 'Advanced features need paid plans'],
    ['crm', 'marketing', 'sales']
  ),
  'tool-rows': details(
    ['Analysing a table with plain-language questions', 'Bringing web data into a spreadsheet'],
    ['Works like a familiar spreadsheet', 'Built-in connections to other services'],
    ['Fewer functions than Excel', 'AI results need checking'],
    ['spreadsheets', 'data-analysis']
  ),
  'tool-jasper': details(
    ['Marketing copy in a brand voice', 'Planning content for several channels'],
    ['Keeps to a defined brand voice', 'Made for marketing teams'],
    ['Paid product', 'Facts in the text must be checked'],
    ['marketing', 'copywriting', 'brand-voice']
  ),
};
