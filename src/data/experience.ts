/**
 * Where you have worked, as lanes on a timeline. A lane is one place; each role in it is a
 * bar. Dates are "YYYY-MM" and the end month is included. Anything that starts after today
 * is drawn as upcoming. Everything in [brackets] is a placeholder to replace.
 */
export interface Role {
  title: string;
  start: string;
  end: string;
  summary: string;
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
}

export const experience: Experience[] = [
  {
    id: 'unc',
    org: 'UNC Chapel Hill',
    kind: 'Education',
    blurb: 'Studying Computer Science and Philosophy, with a minor in Music. [GPA, honours or anything else worth a line.]',
    roles: [
      {
        title: 'Computer Science & Philosophy',
        start: '2024-08',
        end: '2028-05',
        summary: 'Minor in Music. [Expected graduation, and anything about the program.]',
      },
    ],
    bullets: [],
    tags: [],
    groups: [
      { label: 'Computer science', items: ['[Course]', '[Course]', '[Course]'] },
      { label: 'Philosophy', items: ['[Course]', '[Course]'] },
      { label: 'Music', items: ['[Course]'] },
    ],
  },
  {
    id: 'app-team-carolina',
    org: 'App Team Carolina',
    kind: 'Student engineering team, UNC',
    blurb: 'Joined in my first year and have grown with the team since.',
    roles: [
      {
        title: 'Production team',
        start: '2024-08',
        end: '2025-07',
        summary: 'Joined as a freshman and worked on production teams. [What you built and your part in it.]',
      },
      {
        title: 'Team lead',
        start: '2025-08',
        end: '2026-12',
        summary: '[What you led, how big the team was, what you shipped.]',
      },
      {
        title: 'CTO',
        start: '2027-01',
        end: '2027-12',
        summary: '[What you will be responsible for as CTO.]',
      },
    ],
    bullets: [],
    tags: ['[Tech]', '[Tech]'],
  },
  {
    id: 'kentik',
    org: 'Kentik',
    kind: 'Internship',
    blurb: '[One line about the company and the team you were on.]',
    roles: [
      {
        title: 'Intern',
        start: '2026-06',
        end: '2026-08',
        summary: '[Your role title and what the summer was about.]',
      },
    ],
    bullets: ['[What you built or changed.]', '[A result, a number, or something that shipped.]'],
    tags: ['[Tech]', '[Tech]'],
  },
  {
    id: 'appian',
    org: 'Appian',
    kind: 'Internship',
    blurb: '[One line about the company and the team you will be on.]',
    roles: [
      {
        title: 'Intern',
        start: '2027-06',
        end: '2027-08',
        summary: '[What you expect to work on.]',
      },
    ],
    bullets: [],
    tags: [],
  },
];
