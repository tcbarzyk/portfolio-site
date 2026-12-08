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
  /** A shorter name for the timeline; the description keeps the full title. */
  short?: string;
  /** A still shorter name, for a phone. */
  tiny?: string;
  /** Draw the bar over these months instead, to give a short role more presence. The dates written stay true. */
  drawn?: { start: string; end: string };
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
  /** Lists, each led in by a sentence, such as favorite classes. */
  groups?: { label: string; items: string[] }[];
}

export const experience: Experience[] = [
  {
    id: 'unc',
    org: 'UNC Chapel Hill',
    kind: 'Education',
    blurb: 'Studying Computer Science and Philosophy, with a minor in Music. <span class="xv-heels">Go Heels!</span>',
    roles: [
      {
        title: 'Computer Science & Philosophy',
        start: '2024-08',
        end: '2028-05',
        summary: 'I plan to graduate in May 2028. In summer 2025 I studied technology, ethics and culture in Stockholm.',
      },
    ],
    bullets: [],
    tags: [],
    groups: [
      {
        label: 'Some of my favorite classes include:',
        items: ['Discrete Math', 'Jazz Theory', 'Philosophy of Film', 'Analysis of Data Structures', 'Philosophy of Science'],
      },
    ],
  },
  {
    id: 'app-team-carolina',
    org: 'App Team Carolina',
    kind: 'Student org',
    blurb: "UNC's student iOS development team. Members learn iOS development together, then design and build apps for clients, including local nonprofits.",
    roles: [
      {
        title: 'Apprentice',
        start: '2024-08',
        end: '2025-07',
        summary: 'The iOS development bootcamp and then the apprenticeship, where I learned SwiftUI and built Reading List and Trailbook.',
      },
      {
        title: 'Developer',
        start: '2025-08',
        end: '2026-07',
        summary: 'Developer on PORCH, a SwiftUI and Firebase app supporting over 10,000 lb of food donations a month.',
      },
      {
        title: 'Team Lead', tiny: 'Lead',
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
    blurb: 'A network intelligence company whose platform helps businesses and internet providers see, troubleshoot and optimize their network traffic.',
    roles: [
      {
        title: 'Software Engineering Intern',
        short: 'SWE Intern',
        start: '2026-05',
        end: '2026-08',
        drawn: { start: '2026-04', end: '2026-09' },
        summary: 'Built /explain, my main project: a Go endpoint that collects query plans across a distributed query engine to show why a query is slow. Added a visual dashboard and AI-assisted investigation, cutting token usage by over 90%.',
      },
    ],
    bullets: [],
    tags: ['Go', 'JavaScript', 'PostgreSQL', 'LLMs'],
  },
];
