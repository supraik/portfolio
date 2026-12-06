/**
 * ALL personal content for the site lives here.
 * Components read from this file only — edit content here, never in components.
 *
 * Sources: supratik_backend.pdf (resume) + facts confirmed by Supratik.
 * Rule: never add projects, metrics or experience that are not in those sources.
 * Anything unconfirmed is marked `TODO(supratik)` and rendered visibly on the site.
 *
 * How to add / remove / reorder projects: see docs/PROJECTS.md
 */

export type Link = { label: string; href: string };

export type FeaturedProject = {
  /** GitHub repo name (owner = profile.github.username). Used for stars/links. */
  repo?: string;
  name: string;
  stack: string[];
  date: string;
  summary: string;
  highlights: string[];
  links: Link[];
};

export type Experience = {
  org: string;
  role: string;
  location: string;
  start: string;
  end: string; // "Present" for ongoing
  highlights: string[];
};

export const profile = {
  name: 'Supratik Mukherjee',
  role: 'Software Engineer · Backend & AI/ML',
  // DRAFT pitch written from the resume — TODO(supratik): review / rewrite.
  pitch:
    'I build backend systems from first principles — a version-control system in C++ and Go, AI-powered internal tooling at Google, and now backend services at Procol.',
  location: 'India',
  email: 'supratiksm10@gmail.com',
  resume: {
    href: '/Supratik_Mukherjee_Resume.pdf',
    filename: 'Supratik_Mukherjee_Resume.pdf',
  },
  github: { username: 'supraik', href: 'https://github.com/supraik' },
  linkedin: { href: 'https://www.linkedin.com/in/supratik-mukherjee-7051a1287/' },
} as const;

/** Contact section intro. DRAFT — TODO(supratik): confirm wording (it's not from the resume). */
export const contactBlurb =
  'Open to backend engineering conversations — internships, full-time roles, or just talking systems. The fastest way to reach me is email or LinkedIn.';

export const about: string[] = [
  'I’m a B.Tech Computer Science student at Jaypee Institute of Information Technology, Noida, focused on backend engineering.',
  'I’m currently a Backend Engineer intern at Procol. Before that, as a Software Engineering Intern at Google, I designed and built ProcureSenseAI — an AI-powered internal platform that replaced manual spreadsheet workflows across three regions.',
  'I like understanding systems from the inside: I’ve built a Git-like version-control system in C++ with a Go server, RAG pipelines over vector stores, and I compete regularly in algorithmic programming.',
];

/** Skill groups. Only skills from the resume. */
export const skills: { group: string; items: string[] }[] = [
  { group: 'Languages', items: ['C++', 'Python', 'Go', 'Java', 'JavaScript', 'SQL'] },
  { group: 'Backend', items: ['Node.js', 'gRPC', 'Socket.io'] },
  { group: 'Frontend', items: ['React', 'Angular', 'RxJS'] },
  { group: 'AI / ML', items: ['LangChain', 'Hugging Face'] },
  { group: 'Databases', items: ['MySQL', 'Pinecone'] },
  // Resume has no DevOps/Cloud skills — TODO(supratik): add any you want listed here.
  { group: 'Tools & Infra', items: ['Git', 'Linux', 'Bazel (Blaze)', 'GoogleTest', 'VS Code'] },
  {
    group: 'Fundamentals',
    items: ['Data Structures & Algorithms', 'OOP', 'Multithreading', 'Computer Networks', 'DBMS'],
  },
];

export const experience: Experience[] = [
  {
    org: 'Procol',
    role: 'Backend Engineer Intern',
    location: 'TODO(supratik): city / remote',
    start: 'Oct 2026',
    end: 'Present',
    highlights: ['TODO(supratik): 1–3 bullets on what you work on at Procol (only what you are allowed to share).'],
  },
  {
    org: 'Google India',
    role: 'Software Engineering Intern',
    location: 'Bengaluru, India',
    start: 'Jun 2026',
    end: 'Aug 2026',
    highlights: [
      'Designed and implemented ProcureSenseAI, an AI-powered internal platform for tracking, managing, and procuring lab items across multiple regions, centralizing the procurement lifecycle.',
      'Built the platform’s data model and automated pipeline, replacing manual spreadsheet workflows across three regions and eliminating 8 hours/week of manual tracking.',
      'Optimized end-to-end procurement workflow orchestration, reducing overall turnaround time by 20% through streamlined automation.',
      'Designed and proposed a reinforcement-learning model that learns from historical procurement decisions to improve recommendation quality over time.',
      'Collaborated with regional stakeholders to gather requirements, resolve cross-functional challenges, and deliver a solution for an open-ended engineering problem.',
    ],
  },
  {
    org: 'Knuth Programming Hub',
    role: 'Technical Coordinator',
    location: 'Noida, India',
    start: 'May 2025',
    end: 'May 2026',
    highlights: [
      'Organized and conducted 5+ coding competitions with 300+ participants, designing algorithmic problems and gathering structured participant feedback.',
      'Led a 15-member technical team and introduced standardized workflows to improve event setup efficiency and team collaboration.',
    ],
  },
];

export const education = [
  {
    school: 'Jaypee Institute of Information Technology',
    degree: 'B.Tech in Computer Science',
    detail: 'CGPA: 8.3/10',
    location: 'Noida, India',
    start: 'Jun 2023',
    end: 'Jun 2027',
  },
  {
    school: 'Glorious Academy',
    degree: 'Class XII, CBSE',
    detail: 'Grade: 90.6%',
    location: '',
    start: 'Aug 2022',
    end: 'May 2023',
  },
];

/** Featured projects (from the resume). Order here = order on the page. */
export const featuredProjects: FeaturedProject[] = [
  {
    repo: 'Mygit',
    name: 'Mygit',
    stack: ['C++', 'Go', 'GoogleTest'],
    date: 'Jan 2024',
    summary: 'A Git-like version-control system built from scratch, with a Go server for remote push/pull.',
    highlights: [
      'Engineered a custom version-control system from scratch in C++, implementing core Git operations (init, commit, branch, merge, push, pull) with object hashing, staging, and branching logic.',
      'Built a companion backend HTTP server in Go exposing remote repository operations, enabling network-based push/pull workflows against a self-hosted repository.',
      'Wrote automated unit tests using GoogleTest for core repository operations (commit, branch, merge, push, pull), validating API behavior between the client and server.',
    ],
    links: [{ label: 'GitHub', href: 'https://github.com/supraik/Mygit' }],
  },
  {
    repo: 'RAG-based-Medical-Chatbot',
    name: 'RAG-Based Medical Chatbot',
    stack: ['Python', 'LangChain', 'Hugging Face', 'Pinecone'],
    date: 'Jul 2025',
    summary: 'Retrieval-augmented chatbot that answers questions grounded in uploaded medical documents.',
    highlights: [
      'Built a full-stack Retrieval-Augmented Generation (RAG) chatbot with a vanilla HTML/CSS/JavaScript frontend, using LangChain and Hugging Face open-source LLMs, enabling users to query uploaded medical documents and receive context-aware answers.',
      'Implemented an end-to-end ingestion pipeline for PDF extraction, chunking, embedding generation, and vector storage in Pinecone, grounding LLM responses through semantic retrieval to reduce hallucinations.',
    ],
    links: [{ label: 'GitHub', href: 'https://github.com/supraik/RAG-based-Medical-Chatbot' }],
  },
  {
    repo: 'SMART-ROCKET',
    name: 'SMART-ROCKET',
    stack: ['Python', 'Pygame', 'Genetic Algorithms'],
    date: 'Jun 2025',
    summary: 'Genetic-algorithm simulation where a population of rockets learns to navigate obstacles.',
    highlights: [
      'Developed a genetic-algorithm simulation evolving a population of 100 rockets for autonomous obstacle navigation using crossover, mutation, and fitness-based selection.',
      'Implemented elitism (top 5% preservation), dynamic mutation-rate scheduling, and convergence detection, achieving a 95%+ success rate with real-time visualization.',
    ],
    links: [{ label: 'GitHub', href: 'https://github.com/supraik/SMART-ROCKET' }],
  },
];

/**
 * Extra GitHub repos shown as cards. Their description/language/stars come
 * from the GitHub API at build time (src/data/github.json) — nothing is
 * written by hand. See docs/PROJECTS.md.
 */
export const github = {
  /** Repos shown as cards, in this order. */
  showcase: [
    'http-server-cpp',
    'Sql-query-to-Nosql-query',
    'Behavior-Based-Suspicious-Process-Detector',
    'scrapper-backend-service',
    'URL-shortener',
    'ChatSecure-Plaintext-vs-Encrypted-Messages-in-Wireshark',
  ],
  /** Never shown anywhere, even if added to showcase by mistake. */
  hidden: [] as string[],
  excludeForks: true,
  excludeArchived: true,
};

export const achievements: string[] = [
  'Top 3 in Execute 25.2 (200+ participants), Top 9 in Encode 24.1 (150+ participants), and Top 3 in Knuth September round.',
  'Solved 600+ LeetCode problems with a 1802 rating (top 8.1% globally); CodeChef rating of 1518.',
];

export const site = {
  title: 'Supratik Mukherjee — Backend Engineer',
  description:
    'Supratik Mukherjee — backend-focused software engineer. Projects in C++, Go and Python; previously SWE Intern at Google, currently Backend Engineer intern at Procol.',
  lang: 'en',
  themeColor: '#0d1117',
};
