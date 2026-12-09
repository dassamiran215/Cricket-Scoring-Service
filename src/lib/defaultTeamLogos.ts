export interface DefaultTeamLogoMeta {
  id: string;
  label: string;
  svg: string;
}

const RAW_DEFAULT_LOGOS: Array<{
  num: string;
  label: string;
  bgStart: string;
  bgEnd: string;
  ring: string;
  artwork: string;
}> = [
  {
    num: '01',
    label: 'Royal Lion Crown',
    bgStart: '#991b1b',
    bgEnd: '#450a0a',
    ring: '#fbbf24',
    artwork: `
      <path d="M60 16 L88 26 V58 C88 79 74 96 60 104 C46 96 32 79 32 58 V26 Z" fill="rgba(0,0,0,0.28)" stroke="#fbbf24" stroke-width="3"/>
      <path d="M38 47 L46 33 L55 43 L60 28 L65 43 L74 33 L82 47 Z" fill="#fbbf24"/>
      <rect x="40" y="50" width="40" height="7" rx="3.5" fill="#fef08a"/>
      <path d="M44 63 H76 L70 84 L60 91 L50 84 Z" fill="#f59e0b"/>
      <circle cx="53" cy="71" r="2.8" fill="#450a0a"/>
      <circle cx="67" cy="71" r="2.8" fill="#450a0a"/>
      <path d="M56 80 L60 77 L64 80 L60 85 Z" fill="#450a0a"/>
    `,
  },
  {
    num: '02',
    label: 'Bengal Tiger Strike',
    bgStart: '#f59e0b',
    bgEnd: '#9a3412',
    ring: '#fef3c7',
    artwork: `
      <circle cx="60" cy="60" r="41" fill="#1c1917" stroke="#fde68a" stroke-width="3"/>
      <path d="M35 34 L50 48 L36 53 Z" fill="#f59e0b"/>
      <path d="M85 34 L70 48 L84 53 Z" fill="#f59e0b"/>
      <path d="M34 62 L52 60 L38 72 Z" fill="#fb923c"/>
      <path d="M86 62 L68 60 L82 72 Z" fill="#fb923c"/>
      <path d="M45 48 L56 54 L46 57 Z" fill="#fef08a"/>
      <path d="M75 48 L64 54 L74 57 Z" fill="#fef08a"/>
      <path d="M50 74 Q60 66 70 74 L65 86 H55 Z" fill="#fbbf24"/>
      <path d="M58 29 L60 44 L62 29 Z" fill="#fbbf24"/>
    `,
  },
  {
    num: '03',
    label: 'Sky Falcon Wings',
    bgStart: '#0284c7',
    bgEnd: '#1e3a8a',
    ring: '#bae6fd',
    artwork: `
      <path d="M22 44 C38 38 48 44 60 56 C72 44 82 38 98 44 C88 57 78 62 66 64 L78 76 L60 71 L42 76 L54 64 C42 62 32 57 22 44 Z" fill="#f8fafc"/>
      <path d="M60 24 L68 42 L60 52 L52 42 Z" fill="#38bdf8"/>
      <path d="M60 74 L70 96 L60 89 L50 96 Z" fill="#bae6fd"/>
      <circle cx="60" cy="40" r="3" fill="#0f172a"/>
    `,
  },
  {
    num: '04',
    label: 'Thunder Bolt',
    bgStart: '#4f46e5',
    bgEnd: '#1e1b4b',
    ring: '#fde047',
    artwork: `
      <polygon points="60,15 98,38 98,82 60,105 22,82 22,38" fill="rgba(15,23,42,0.45)" stroke="#a5b4fc" stroke-width="3"/>
      <path d="M67 22 L38 64 H58 L50 98 L84 54 H63 Z" fill="#fde047" stroke="#fef9c3" stroke-width="2" stroke-linejoin="round"/>
    `,
  },
  {
    num: '05',
    label: 'Rising Phoenix',
    bgStart: '#e11d48',
    bgEnd: '#881337',
    ring: '#fdba74',
    artwork: `
      <path d="M60 20 C68 33 69 44 60 54 C51 44 52 33 60 20 Z" fill="#fef08a"/>
      <path d="M24 46 C36 44 48 54 56 68 C42 70 30 62 24 46 Z" fill="#fb923c"/>
      <path d="M96 46 C84 44 72 54 64 68 C78 70 90 62 96 46 Z" fill="#fb923c"/>
      <path d="M32 72 C44 68 54 74 60 88 C66 74 76 68 88 72 C79 86 70 95 60 100 C50 95 41 86 32 72 Z" fill="#fde047"/>
      <circle cx="60" cy="63" r="8" fill="#fff1f2"/>
    `,
  },
  {
    num: '06',
    label: 'Emerald Viper',
    bgStart: '#059669',
    bgEnd: '#022c22',
    ring: '#6ee7b7',
    artwork: `
      <path d="M60 22 C84 22 92 42 84 62 C78 74 68 78 60 98 C52 78 42 74 36 62 C28 42 36 22 60 22 Z" fill="#064e3b" stroke="#34d399" stroke-width="3.5"/>
      <path d="M46 46 L56 52 L47 56 Z" fill="#bef264"/>
      <path d="M74 46 L64 52 L73 56 Z" fill="#bef264"/>
      <path d="M52 67 L55 78 L58 68 Z" fill="#ecfdf5"/>
      <path d="M68 67 L65 78 L62 68 Z" fill="#ecfdf5"/>
      <path d="M60 76 V90 L55 96 M60 90 L65 96" stroke="#fb7185" stroke-width="3" fill="none" stroke-linecap="round"/>
    `,
  },
  {
    num: '07',
    label: 'Night Panther',
    bgStart: '#334155',
    bgEnd: '#090d16',
    ring: '#22d3ee',
    artwork: `
      <path d="M32 30 L48 40 L60 36 L72 40 L88 30 L85 60 L73 86 L60 94 L47 86 L35 60 Z" fill="#0f172a" stroke="#64748b" stroke-width="3"/>
      <path d="M42 54 L55 58 L46 62 Z" fill="#22d3ee"/>
      <path d="M78 54 L65 58 L74 62 Z" fill="#22d3ee"/>
      <path d="M28 88 L88 28" stroke="#38bdf8" stroke-width="4" stroke-linecap="round" opacity="0.85"/>
      <path d="M54 74 H66 L60 81 Z" fill="#94a3b8"/>
    `,
  },
  {
    num: '08',
    label: 'Golden Bull',
    bgStart: '#d97706',
    bgEnd: '#451a03',
    ring: '#fde68a',
    artwork: `
      <path d="M24 30 C24 52 38 56 46 52 L42 36 C36 39 30 36 24 30 Z" fill="#fef3c7"/>
      <path d="M96 30 C96 52 82 56 74 52 L78 36 C84 39 90 36 96 30 Z" fill="#fef3c7"/>
      <path d="M42 48 H78 L72 82 L60 92 L48 82 Z" fill="#78350f" stroke="#fbbf24" stroke-width="3"/>
      <circle cx="51" cy="62" r="3" fill="#fef08a"/>
      <circle cx="69" cy="62" r="3" fill="#fef08a"/>
      <circle cx="60" cy="88" r="8" fill="none" stroke="#fde047" stroke-width="3.5"/>
    `,
  },
  {
    num: '09',
    label: 'Crossed Willow',
    bgStart: '#16a34a',
    bgEnd: '#115e59',
    ring: '#bbf7d0',
    artwork: `
      <line x1="50" y1="28" x2="50" y2="88" stroke="#fef08a" stroke-width="4" stroke-linecap="round"/>
      <line x1="60" y1="28" x2="60" y2="88" stroke="#fef08a" stroke-width="4" stroke-linecap="round"/>
      <line x1="70" y1="28" x2="70" y2="88" stroke="#fef08a" stroke-width="4" stroke-linecap="round"/>
      <line x1="47" y1="28" x2="73" y2="28" stroke="#fde047" stroke-width="4" stroke-linecap="round"/>
      <g transform="rotate(-38 60 64)">
        <rect x="54" y="24" width="12" height="52" rx="4" fill="#f8fafc" stroke="#0f172a" stroke-width="2"/>
        <rect x="57.5" y="76" width="5" height="22" rx="2" fill="#fbbf24"/>
      </g>
      <g transform="rotate(38 60 64)">
        <rect x="54" y="24" width="12" height="52" rx="4" fill="#e2e8f0" stroke="#0f172a" stroke-width="2"/>
        <rect x="57.5" y="76" width="5" height="22" rx="2" fill="#fbbf24"/>
      </g>
    `,
  },
  {
    num: '10',
    label: 'Blazing Seam',
    bgStart: '#dc2626',
    bgEnd: '#4c0519',
    ring: '#fda4af',
    artwork: `
      <path d="M20 44 H52 M16 58 H48 M22 72 H54" stroke="#fde047" stroke-width="4.5" stroke-linecap="round"/>
      <circle cx="72" cy="58" r="24" fill="#be123c" stroke="#fecdd3" stroke-width="3"/>
      <path d="M56 39 C67 51 67 65 56 77" fill="none" stroke="#fff1f2" stroke-width="3" stroke-dasharray="4 3"/>
      <path d="M64 36 C75 50 75 66 64 80" fill="none" stroke="#fff1f2" stroke-width="3" stroke-dasharray="4 3"/>
    `,
  },
  {
    num: '11',
    label: 'Ice Wolf',
    bgStart: '#06b6d4',
    bgEnd: '#1e3a8a',
    ring: '#cffafe',
    artwork: `
      <path d="M36 92 L38 50 L30 28 L49 39 L64 34 L86 45 L82 60 L66 64 L78 78 L60 92 Z" fill="#e0f2fe" stroke="#0f172a" stroke-width="2.5" stroke-linejoin="round"/>
      <polygon points="56,47 68,49 60,54" fill="#0284c7"/>
      <path d="M77 24 L80 30 L86 33 L80 36 L77 42 L74 36 L68 33 L74 30 Z" fill="#fef08a"/>
    `,
  },
  {
    num: '12',
    label: 'Sunburst Cup',
    bgStart: '#eab308',
    bgEnd: '#713f12',
    ring: '#fef9c3',
    artwork: `
      <path d="M60 18 L66 32 L81 26 L75 41 L90 46 L77 56 L87 69 L72 72 L60 88 L48 72 L33 69 L43 56 L30 46 L45 41 L39 26 L54 32 Z" fill="rgba(255,255,255,0.2)"/>
      <path d="M40 36 H80 L74 62 C72 71 66 75 60 75 C54 75 48 71 46 62 Z" fill="#fef08a" stroke="#451a03" stroke-width="2.5"/>
      <rect x="56" y="75" width="8" height="14" fill="#fde047"/>
      <rect x="44" y="88" width="32" height="8" rx="3" fill="#fef08a"/>
      <path d="M40 42 H32 C29 52 33 58 43 58" fill="none" stroke="#fef08a" stroke-width="3.5"/>
      <path d="M80 42 H88 C91 52 87 58 77 58" fill="none" stroke="#fef08a" stroke-width="3.5"/>
    `,
  },
  {
    num: '13',
    label: 'Ocean Trident',
    bgStart: '#0d9488',
    bgEnd: '#0f172a',
    ring: '#5eead4',
    artwork: `
      <path d="M60 18 V96" stroke="#99f6e4" stroke-width="5.5" stroke-linecap="round"/>
      <path d="M36 30 V52 C36 62 46 66 60 66 C74 66 84 62 84 52 V30" fill="none" stroke="#5eead4" stroke-width="5" stroke-linecap="round"/>
      <polygon points="60,14 67,29 53,29" fill="#f0fdfa"/>
      <polygon points="36,20 42,33 30,33" fill="#99f6e4"/>
      <polygon points="84,20 90,33 78,33" fill="#99f6e4"/>
      <path d="M24 88 Q42 78 60 88 T96 88" fill="none" stroke="#2dd4bf" stroke-width="4" stroke-linecap="round"/>
    `,
  },
  {
    num: '14',
    label: 'Mountain Hawk',
    bgStart: '#c026d3',
    bgEnd: '#3b0764',
    ring: '#f5d0fe',
    artwork: `
      <polygon points="20,90 48,44 65,70 78,50 100,90" fill="#1e1b4b" stroke="#e879f9" stroke-width="2.5" stroke-linejoin="round"/>
      <polygon points="48,44 56,57 49,54 41,58" fill="#fae8ff"/>
      <polygon points="78,50 85,62 78,59 71,62" fill="#fae8ff"/>
      <path d="M32 34 C44 26 55 30 62 39 C70 30 82 26 92 34 C81 36 72 41 62 49 C53 41 44 36 32 34 Z" fill="#fef08a"/>
    `,
  },
  {
    num: '15',
    label: 'Spartan Knight',
    bgStart: '#475569',
    bgEnd: '#0f172a',
    ring: '#cbd5e1',
    artwork: `
      <path d="M40 34 C44 19 60 15 76 23 L82 36 C68 32 54 32 40 34 Z" fill="#ef4444"/>
      <path d="M36 40 H82 L80 68 L69 92 L63 92 V68 H57 V92 L51 92 L40 68 Z" fill="#e2e8f0" stroke="#1e293b" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M44 54 L57 58 V63 H44 Z" fill="#0f172a"/>
      <path d="M76 54 L63 58 V63 H76 Z" fill="#0f172a"/>
    `,
  },
  {
    num: '16',
    label: 'Dragon Crest',
    bgStart: '#65a30d',
    bgEnd: '#14532d',
    ring: '#d9f99d',
    artwork: `
      <path d="M34 86 C26 66 32 42 52 34 L45 24 L62 29 L74 21 L73 34 C86 38 92 54 84 68 C78 78 68 82 60 94 C58 81 66 73 72 64 C76 56 70 46 60 46 C48 46 44 62 50 76 L34 86 Z" fill="#fef08a" stroke="#14532d" stroke-width="2"/>
      <circle cx="61" cy="60" r="7" fill="#ef4444" stroke="#fef9c3" stroke-width="2"/>
      <circle cx="67" cy="36" r="2.6" fill="#14532d"/>
    `,
  },
];

function buildSvgDataUri(entry: (typeof RAW_DEFAULT_LOGOS)[number]): string {
  const gradId = `crestBg${entry.num}`;
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">`,
    `<defs><linearGradient id="${gradId}" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="${entry.bgStart}"/>`,
    `<stop offset="100%" stop-color="${entry.bgEnd}"/>`,
    `</linearGradient></defs>`,
    `<rect width="120" height="120" rx="24" fill="url(#${gradId})"/>`,
    `<rect x="5" y="5" width="110" height="110" rx="20" fill="none" stroke="${entry.ring}" stroke-opacity="0.45" stroke-width="2.5"/>`,
    entry.artwork.replace(/\s+/g, ' ').trim(),
    `</svg>`,
  ].join('');
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const DEFAULT_TEAM_LOGO_TOKEN_RE = /^default:\/\/crest-(?:0[1-9]|1[0-6])$/;

export const DEFAULT_TEAM_LOGOS: DefaultTeamLogoMeta[] = RAW_DEFAULT_LOGOS.map((entry) => ({
  id: `default://crest-${entry.num}`,
  label: entry.label,
  svg: buildSvgDataUri(entry),
}));

export const DEFAULT_TEAM_LOGO_IDS: string[] = DEFAULT_TEAM_LOGOS.map((l) => l.id);

const DEFAULT_LOGO_URI_BY_ID = new Map<string, string>(
  DEFAULT_TEAM_LOGOS.map((l) => [l.id, l.svg])
);

export function isDefaultTeamLogoToken(raw: string | undefined | null): boolean {
  return DEFAULT_TEAM_LOGO_TOKEN_RE.test((raw ?? '').trim());
}

export function resolveTeamLogoUrl(raw: string | undefined | null): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return '';
  if (DEFAULT_TEAM_LOGO_TOKEN_RE.test(trimmed)) {
    return DEFAULT_LOGO_URI_BY_ID.get(trimmed) ?? '';
  }
  return trimmed;
}

export interface TeamLogoAssignable {
  id: string;
  logo_url?: string | null;
  created_at?: string;
}

function compareTeamCreationOrder(a: TeamLogoAssignable, b: TeamLogoAssignable): number {
  const aTime = a.created_at ?? '';
  const bTime = b.created_at ?? '';
  if (aTime !== bTime) {
    return aTime < bTime ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export interface AssignedTeamLogoResult<T extends TeamLogoAssignable> {
  teams: T[];
  logoById: Record<string, string>;
  backfillUpdates: Array<{ id: string; logoUrl: string }>;
}

/**
 * Deterministically assigns up to 16 distinct default logos (`default://crest-01` .. `16`)
 * to teams without an uploaded custom logo. Guarantees 1-to-1 uniqueness: no two teams
 * ever share the same default logo, and existing custom uploads stay untouched.
 */
export function assignUniqueDefaultLogosToTeams<T extends TeamLogoAssignable>(
  teams: T[]
): AssignedTeamLogoResult<T> {
  const ordered = [...teams].sort(compareTeamCreationOrder);
  const usedDefaults = new Set<string>();
  const resolvedById = new Map<string, string>();

  // Pass 1: preserve valid custom logos and the first holder of each valid default token.
  for (const team of ordered) {
    const raw = (team.logo_url ?? '').trim();
    if (!raw) continue;
    if (isDefaultTeamLogoToken(raw)) {
      if (!usedDefaults.has(raw)) {
        usedDefaults.add(raw);
        resolvedById.set(team.id, raw);
      }
      // If duplicated in DB by race condition, leave unresolved for Pass 2 reassignment.
      continue;
    }
    resolvedById.set(team.id, raw);
  }

  // Pass 2: assign the next unused default logo to every team lacking a unique logo.
  const backfillUpdates: Array<{ id: string; logoUrl: string }> = [];
  for (const team of ordered) {
    if (resolvedById.has(team.id)) continue;
    const nextLogo = DEFAULT_TEAM_LOGO_IDS.find((id) => !usedDefaults.has(id));
    if (!nextLogo) {
      // All 16 default logos are already allocated — never reuse another team's logo.
      resolvedById.set(team.id, '');
      continue;
    }
    usedDefaults.add(nextLogo);
    resolvedById.set(team.id, nextLogo);
    if ((team.logo_url ?? '').trim() !== nextLogo) {
      backfillUpdates.push({ id: team.id, logoUrl: nextLogo });
    }
  }

  const logoById: Record<string, string> = {};
  for (const [id, logo] of resolvedById.entries()) {
    logoById[id] = logo;
  }

  const normalizedTeams = teams.map((team) => ({
    ...team,
    logo_url: resolvedById.get(team.id) ?? '',
  }));

  return {
    teams: normalizedTeams,
    logoById,
    backfillUpdates,
  };
}

/**
 * Picks the first unused default logo token after accounting for all currently active
 * teams (including resolving any existing empty-logo teams in chronological order so
 * older teams claim earlier crests first). Returns null when all 16 are taken.
 */
export function pickNextAvailableDefaultLogo(existingTeams: TeamLogoAssignable[]): string | null {
  const { logoById } = assignUniqueDefaultLogosToTeams(existingTeams);
  const used = new Set<string>();
  for (const logo of Object.values(logoById)) {
    if (isDefaultTeamLogoToken(logo)) {
      used.add(logo);
    }
  }
  return DEFAULT_TEAM_LOGO_IDS.find((id) => !used.has(id)) ?? null;
}
