/**
 * Where you have worked, as lanes on a timeline. A lane is one place; each role in it is a
 * bar. Dates are "YYYY-MM" and the end month is included. Anything that starts after today
 * is drawn as upcoming.
 */
export interface Role {
  title: string;
  start: string;
  end: string;
  summary: string;
}

/** A school, told in a few paragraphs rather than as a list of roles. */
export interface Education {
  /** In order: a string is a paragraph, and a list of strings is a bullet list. */
  body: (string | string[])[];
  cheer: string;
}

export interface Experience {
  id: string;
  /** The name beside the lane. */
  org: string;
  /** A few words under the name. */
  kind: string;
  blurb: string;
  roles: Role[];
  bullets: string[];
  tags: string[];
  /** Lists under a heading, such as coursework by subject. */
  groups?: { label: string; items: string[] }[];
  /** Shown in place of the blurb, roles and bullets. */
  education?: Education;
}

export const experience: Experience[] = [
  {
    id: 'unc',
    org: 'UNC Chapel Hill',
    kind: 'Education',
    blurb: '',
    roles: [
      {
        title: 'Computer Science & Philosophy',
        start: '2024-08',
        end: '2028-05',
        summary: 'Minor in Music. Graduating May 2028.',
      },
    ],
    bullets: [],
    tags: [],
    education: {
      body: [
        "I'm studying for a B.S. in Computer Science and Philosophy, with a minor in Music. I plan to graduate in May 2028.",
        'Some of my favorite classes so far:',
        ['Discrete Math', 'Jazz Theory', 'Philosophy of Film', 'Analysis of Data Structures', 'Philosophy of Science'],
        'In the summer of 2025 I studied abroad in Stockholm, Sweden, taking a course on technology, ethics and culture.',
      ],
      cheer: 'Go Heels!',
    },
  },
  {
    id: 'app-team-carolina',
    org: 'App Team Carolina',
    kind: 'Student org',
    blurb: 'Joined in my first year and have grown with the team since.',
    roles: [
      {
        title: 'Apprentice',
        start: '2024-08',
        end: '2025-07',
        summary: 'The iOS development bootcamp and then the apprenticeship, where I learned SwiftUI and built Reading List and Trailbook.',
      },
      {
        title: 'PORCH developer',
        start: '2025-08',
        end: '2026-07',
        summary: 'Developer on PORCH, a SwiftUI and Firebase app supporting over 10,000 lb of food donations a month.',
      },
      {
        title: 'Team lead',
        start: '2026-08',
        end: '2026-12',
        summary: 'Leading development of Scalpel, a SwiftUI tracking app for UNC Hospital.',
      },
      {
        title: 'CTO',
        start: '2027-01',
        end: '2027-12',
        summary: 'Selected as CTO from spring 2027, overseeing technical strategy and engineering teams across the organization.',
      },
    ],
    bullets: [],
    tags: ['SwiftUI', 'Firebase'],
  },
  {
    id: 'kentik',
    org: 'Kentik',
    kind: 'Internship',
    blurb: 'Software engineering intern on the query team at a network observability company, working on its distributed query engine.',
    roles: [
      {
        title: 'SWE intern',
        start: '2026-05',
        end: '2026-08',
        summary: 'Built tools that help engineers diagnose slow queries.',
      },
    ],
    bullets: [
      'Built an /explain endpoint in Go that concurrently collects query plans from multiple planner services, returning partial results when subqueries fail.',
      'Developed a companion web dashboard with radar chart and Sankey diagram views of query shape and subquery distribution.',
      'Connected /explain to an internal LLM service with a multi-step investigation workflow, cutting token usage by over 90%.',
      'Migrated a core query service from pq to pgx, fixing an intermittent plan-caching failure and versioning the API so consumers did not break.',
    ],
    tags: ['Go', 'JavaScript', 'PostgreSQL', 'LLMs'],
  },
  {
    id: 'appian',
    org: 'Appian',
    kind: 'Internship',
    blurb: 'An internship coming up in summer 2027.',
    roles: [
      {
        title: 'Intern',
        start: '2027-06',
        end: '2027-08',
        summary: '',
      },
    ],
    bullets: [],
    tags: [],
  },
];
