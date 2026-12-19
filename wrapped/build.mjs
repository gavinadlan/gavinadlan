// wrapped/build.mjs
// Builds four "GitHub Wrapped" SVG cards from real GitHub activity.
//   node build.mjs          -> live data from the GitHub GraphQL API (needs GITHUB_TOKEN)
//   node build.mjs --demo   -> sample data, only for previewing the design
// No npm dependencies. Node 20+.

import { readFile, writeFile, mkdir } from 'node:fs/promises';

const here = (p) => new URL(p, import.meta.url);
const cfg = JSON.parse(await readFile(here('./config.json'), 'utf8'));
const DEMO = process.argv.includes('--demo');

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const P = {
  ink: '#121212', cream: '#F3EFE6', aqua: '#3DF5D0', pink: '#F574A2', lilac: '#C4B5FD',
  orange: '#FF6B3D', cobalt: '#1733E6', track: '#E8553A', grey: '#9A9A9A', dark: '#262626',
};

// ──────────────────────────────── data ────────────────────────────────

const QUERY = `
query($login: String!, $from: DateTime!, $to: DateTime!) {
  user(login: $login) {
    contributionsCollection(from: $from, to: $to) {
      totalPullRequestContributions
      totalPullRequestReviewContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
      commitContributionsByRepository(maxRepositories: 50) {
        contributions { totalCount }
        repository { name }
      }
    }
    publicRepos: repositories(privacy: PUBLIC, ownerAffiliations: OWNER) { totalCount }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false, orderBy: { field: PUSHED_AT, direction: DESC }) {
      nodes {
        isPrivate
        pushedAt
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
      }
    }
  }
}`;

async function live(year) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set. Use --demo to preview without it.');
  const now = new Date();
  const from = new Date(Date.UTC(year, 0, 1));
  const end = new Date(Date.UTC(year, 11, 31, 23, 59, 59));
  const to = now < end ? now : end;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'gavinadlan-wrapped' },
    body: JSON.stringify({ query: QUERY, variables: { login: cfg.login, from: from.toISOString(), to: to.toISOString() } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error('GitHub API error: ' + JSON.stringify(json.errors ?? json));
  const u = json.data.user;
  const cc = u.contributionsCollection;
  const today = to.toISOString().slice(0, 10);

  let pool = u.repositories.nodes.filter((r) => r.pushedAt >= from.toISOString());
  if (!pool.length) pool = u.repositories.nodes;
  const langs = new Map();
  for (const r of pool) for (const e of r.languages.edges) langs.set(e.node.name, (langs.get(e.node.name) ?? 0) + e.size);

  return {
    year, to,
    total: cc.contributionCalendar.totalContributions,
    prs: cc.totalPullRequestContributions,
    reviews: cc.totalPullRequestReviewContributions,
    stars: u.repositories.nodes.filter((r) => !r.isPrivate).reduce((s, r) => s + r.stargazerCount, 0),
    publicRepos: u.publicRepos.totalCount,
    days: cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays)
      .filter((d) => d.date.startsWith(String(year)) && d.date <= today)
      .map((d) => ({ date: d.date, count: d.contributionCount })),
    commitsByRepo: Object.fromEntries(cc.commitContributionsByRepository
      .map((r) => [r.repository.name.toLowerCase(), r.contributions.totalCount])),
    langs: [...langs].map(([name, size]) => ({ name, size })),
  };
}

function demo(year) {
  let s = 11;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const to = new Date(Date.UTC(year, 11, 19));
  const days = [];
  for (let d = new Date(Date.UTC(year, 0, 1)); d <= to; d.setUTCDate(d.getUTCDate() + 1)) {
    const busy = [0.3, 0.35, 0.55, 0.6, 0.5, 0.45, 0.4, 0.55, 0.6, 0.75, 0.65, 0.6][d.getUTCMonth()];
    days.push({ date: d.toISOString().slice(0, 10), count: rnd() < busy ? Math.ceil(rnd() * rnd() * 16) : 0 });
  }
  return {
    year, to, demo: true,
    total: days.reduce((a, d) => a + d.count, 0),
    prs: 21, reviews: 9, stars: 14, publicRepos: 38, days,
    commitsByRepo: { racego: 212, kantongin: 168, 'granite-stock-chat': 74 },
    langs: [{ name: 'TypeScript', size: 610 }, { name: 'Go', size: 190 }, { name: 'PHP', size: 90 }, { name: 'CSS', size: 60 }, { name: 'JavaScript', size: 50 }],
  };
}

// ────────────────────────────── analysis ──────────────────────────────

function analyse(d) {
  const byMonth = Array(12).fill(0);
  const byDay = Array(7).fill(0);
  let longest = 0, run = 0, active = 0, best = { count: 0, date: null };
  for (const x of d.days) {
    const dt = new Date(x.date + 'T00:00:00Z');
    byMonth[dt.getUTCMonth()] += x.count;
    byDay[dt.getUTCDay()] += x.count;
    if (x.count > 0) { active++; run++; longest = Math.max(longest, run); } else run = 0;
    if (x.count > best.count) best = { count: x.count, date: x.date };
  }
  let current = 0;
  const rev = [...d.days].reverse();
  for (let i = 0; i < rev.length; i++) {
    if (rev[i].count > 0) current++;
    else if (i === 0) continue; // today without commits doesn't break the streak yet
    else break;
  }
  const topMonth = byMonth.indexOf(Math.max(...byMonth));
  const topDay = byDay.indexOf(Math.max(...byDay));
  const weekendShare = d.total ? (byDay[0] + byDay[6]) / d.total : 0;
  const lt = d.langs.reduce((a, l) => a + l.size, 0) || 1;
  const sorted = [...d.langs].sort((a, b) => b.size - a.size);
  const langs = sorted.slice(0, 4).map((l) => ({ name: l.name, pct: Math.round((l.size / lt) * 100) }));
  const rest = sorted.slice(4).reduce((a, l) => a + l.size, 0);
  if (rest) langs.push({ name: 'Other', pct: Math.round((rest / lt) * 100) });
  return { ...d, byMonth, byDay, longest, current, active, best, topMonth, topDay, weekendShare, langs };
}

function personality(a) {
  if (a.total === 0) return ['The Quiet Season', 'Resting up and plotting the next big thing.'];
  if (a.longest >= 21) return ['The Marathoner', `${a.longest} days in a row. You don't skip leg day.`];
  if (a.weekendShare >= 0.4) return ['The Weekend Warrior', `${Math.round(a.weekendShare * 100)}% of your work landed on weekends.`];
  if (a.best.count >= Math.max(15, a.total * 0.08)) return ['The Flash Sale', `Quiet weeks, then huge drops. Biggest day: ${a.best.count}.`];
  if (a.active >= 150) return ['The Daily Driver', `Active on ${a.active} days. Code is on every day's playlist.`];
  return ['The Steady Shipper', `Active on ${a.active} days. Small commits, real progress.`];
}

// ───────────────────────────── svg helpers ────────────────────────────

const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fmt = (n) => Number(n).toLocaleString('en-US');
const short = (iso) => { const d = new Date(iso + 'T00:00:00Z'); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()].slice(0, 3)}`; };
const fit = (t, maxW, max, em = 0.56) => Math.min(max, Math.floor(maxW / (String(t).length * em)));
const clip = (t, n) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

let FONTS = '';
async function loadFonts() {
  const b = async (f) => (await readFile(here('./fonts/' + f))).toString('base64');
  FONTS = `
  @font-face { font-family: 'WD'; font-weight: 600; src: url(data:font/woff2;base64,${await b('display-600.woff2')}) format('woff2'); }
  @font-face { font-family: 'WD'; font-weight: 800; src: url(data:font/woff2;base64,${await b('display-800.woff2')}) format('woff2'); }
  @font-face { font-family: 'WM'; font-weight: 500; src: url(data:font/woff2;base64,${await b('mono-500.woff2')}) format('woff2'); }`;
}

function card(w, h, bg, body, css = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
<defs><clipPath id="k"><rect width="${w}" height="${h}" rx="30"/></clipPath>
<style>${FONTS}
  .d { font-family: 'WD', 'Bricolage Grotesque', 'Helvetica Neue', Arial, sans-serif; font-weight: 600; letter-spacing: -0.02em; }
  .x { font-weight: 800; }
  .m { font-family: 'WM', 'JetBrains Mono', ui-monospace, Menlo, monospace; font-weight: 500; letter-spacing: 0.12em; }
  ${css}
</style></defs>
<g clip-path="url(#k)"><rect width="${w}" height="${h}" fill="${bg}"/>
${body}
</g></svg>`;
}

const D = (x, y, size, fill, t, extra = '') => `<text class="d" x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${esc(t)}</text>`;
const M = (x, y, size, fill, t, extra = '') => `<text class="m" x="${x}" y="${y}" font-size="${size}" fill="${fill}" ${extra}>${esc(String(t).toUpperCase())}</text>`;

// Story-style progress bar across the top, like Wrapped slides.
function progress(idx, on, off, n = 4) {
  const x0 = 36, x1 = 964, gap = 10, sw = (x1 - x0 - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) =>
    `<rect x="${(x0 + i * (sw + gap)).toFixed(1)}" y="26" width="${sw.toFixed(1)}" height="4" rx="2" fill="${i <= idx ? on : off}"/>`).join('');
}

// Running-track motif (a nod to RaceGo): stadium outline as a path.
const stadium = (cx, cy, w, h) => {
  const r = h / 2, x = cx - w / 2, y = cy - h / 2;
  return `M${x + r} ${y} H${x + w - r} A${r} ${r} 0 0 1 ${x + w - r} ${y + h} H${x + r} A${r} ${r} 0 0 1 ${x + r} ${y} Z`;
};
const lapIcon = (cx, cy, color) => `
  <path d="${stadium(cx, cy, 56, 30)}" fill="none" stroke="${color}" stroke-width="3"/>
  <path d="${stadium(cx, cy, 36, 12)}" fill="none" stroke="${color}" stroke-width="2" opacity=".6"/>
  <circle r="5" fill="${color}"><animateMotion dur="3s" repeatCount="indefinite" path="${stadium(cx, cy, 56, 30)}"/></circle>`;

// ─────────────────────────────── cards ────────────────────────────────

function hero(a) {
  const cx = 845, cy = 262, W = 440, H = 300;
  const lanes = [0, 22, 44, 66].map((d) => stadium(cx, cy, W - d * 2, H - d * 2));
  const run = stadium(cx, cy, W - 33 * 2, H - 33 * 2);
  const body = `
  ${progress(0, P.cream, '#3A3A3A')}
  <circle cx="990" cy="505" r="120" fill="${P.pink}"/>
  <g transform="rotate(-14 ${cx} ${cy})">
    <path d="${lanes[0]}" fill="${P.track}"/>
    <path d="${stadium(cx, cy, W - 176, H - 176)}" fill="${P.aqua}"/>
    ${lanes.slice(1).map((p) => `<path d="${p}" fill="none" stroke="${P.cream}" stroke-opacity=".75" stroke-width="2"/>`).join('')}
    <path d="${stadium(cx, cy, W - 88 * 2, H - 88 * 2)}" fill="none" stroke="${P.cream}" stroke-width="2"/>
    ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${cx - 6}" y="${cy + H / 2 - 88 + i * 14.7}" width="12" height="14.7" fill="${i % 2 ? P.ink : P.cream}"/><rect x="${cx + 6}" y="${cy + H / 2 - 88 + i * 14.7}" width="12" height="14.7" fill="${i % 2 ? P.cream : P.ink}"/>`).join('')}
    <circle r="11" fill="${P.ink}" stroke="${P.cream}" stroke-width="3"><animateMotion dur="7s" repeatCount="indefinite" path="${run}"/></circle>
  </g>
  ${M(54, 100, 16, P.aqua, `@${cfg.login} · year in code`)}
  ${D(48, 205, 108, P.cream, `${cfg.displayName}\u2019s`)}
  ${D(48, 310, 108, P.aqua, String(a.year))}
  ${D(48, 415, 108, P.cream, 'Wrapped')}
  ${D(54, 472, 24, '#BDBDBD', cfg.tagline, 'letter-spacing="0"')}`;
  return card(1000, 520, P.ink, body);
}

function stats(a) {
  // Row 1 — contributions with monthly bars, and the longest streak
  const mMax = Math.max(1, ...a.byMonth);
  const bx0 = 60, bx1 = 590, base = 322, hMax = 74, slot = (bx1 - bx0) / 12;
  const bars = a.byMonth.map((v, i) => {
    const h = Math.max(5, (v / mMax) * hMax), x = bx0 + i * slot, top = i === a.topMonth;
    return `<rect x="${(x + slot * 0.2).toFixed(1)}" y="${(base - h).toFixed(1)}" width="${(slot * 0.6).toFixed(1)}" height="${h.toFixed(1)}" rx="5" fill="${P.ink}" opacity="${top ? 1 : 0.32}"/>
    ${M((x + slot / 2).toFixed(1), base + 30, 13, P.ink, MONTHS[i][0], `text-anchor="middle" opacity="${top ? 1 : 0.6}"`)}`;
  }).join('');

  const tile = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="24" fill="${fill}"/>`;
  const third = (x, fill, label, big, sub, color = P.ink) => `
    ${tile(x, 400, 300, 240, fill)}
    ${M(x + 28, 448, 15, color, label)}
    ${D(x + 24, 568, fit(big, 250, 100), color, big)}
    ${M(x + 28, 612, 12, color, sub)}`;

  // Row 3 — languages
  const segColors = [P.aqua, P.pink, P.lilac, P.orange, P.grey];
  let sx = 30;
  const seg = a.langs.map((l, i) => {
    const w = Math.max(4, (l.pct / 100) * 940);
    const r = `<rect x="${sx.toFixed(1)}" y="752" width="${w.toFixed(1)}" height="26" fill="${segColors[i]}"/>`;
    sx += w;
    return r;
  }).join('');
  let lx = 30;
  const legend = a.langs.map((l, i) => {
    const label = `${l.name} ${l.pct}%`;
    const r = `<rect x="${lx}" y="806" width="13" height="13" rx="3" fill="${segColors[i]}"/>${M(lx + 22, 818, 13, P.cream, label)}`;
    lx += 22 + label.length * 9.4 + 30;
    return r;
  }).join('');

  // Row 5 — contribution heatmap
  const jan1 = new Date(Date.UTC(a.year, 0, 1)).getUTCDay();
  const maxC = Math.max(1, ...a.days.map((x) => x.count));
  const cell = 940 / 53, sz = cell - 3.5;
  const level = (c) => (c === 0 ? 0 : c <= maxC * 0.25 ? 0.35 : c <= maxC * 0.5 ? 0.55 : c <= maxC * 0.75 ? 0.8 : 1);
  const heat = a.days.map((x, i) => {
    const k = i + jan1, col = Math.floor(k / 7), row = k % 7, lv = level(x.count);
    return `<circle cx="${(30 + col * cell + sz / 2).toFixed(1)}" cy="${(1000 + row * cell + sz / 2).toFixed(1)}" r="${(sz / 2).toFixed(1)}" fill="${lv ? P.aqua : P.dark}" ${lv ? `opacity="${lv}"` : ''}/>`;
  }).join('');

  const [pName, pLine] = personality(a);
  const toLabel = `1 Jan to ${short(a.to.toISOString().slice(0, 10))} ${a.year}`;

  const body = `
  ${progress(1, P.cream, '#3A3A3A')}
  ${tile(30, 60, 590, 320, P.aqua)}
  ${M(60, 108, 15, P.ink, 'Contributions')}
  ${D(54, 222, fit(fmt(a.total), 520, 130), P.ink, fmt(a.total), 'style="font-weight:800"')}
  ${bars}
  ${tile(640, 60, 330, 320, P.pink)}
  ${M(668, 108, 15, P.ink, 'Longest streak')}
  ${D(662, 236, 130, P.ink, String(a.longest), 'style="font-weight:800"')}
  ${D(668, 292, 30, P.ink, a.longest === 1 ? 'day in a row' : 'days in a row')}
  ${M(668, 350, 12, P.ink, `Current streak: ${a.current} ${a.current === 1 ? 'day' : 'days'}`)}
  ${third(30, P.lilac, 'Peak month', MONTHS[a.topMonth], `${fmt(a.byMonth[a.topMonth])} contributions`)}
  ${third(350, P.orange, 'Go-to day', DAYS[a.topDay].slice(0, 3), `${fmt(a.byDay[a.topDay])} on ${DAYS[a.topDay]}s`)}
  ${third(670, P.cobalt, 'Stars collected', fmt(a.stars), `Across ${a.publicRepos} public repos`, P.cream)}
  ${lapIcon(915, 446, P.aqua)}
  ${M(34, 724, 15, P.cream, 'Your top genres')}
  ${a.langs[0] ? D(966, 728, 46, P.cream, a.langs[0].name, 'text-anchor="end"') : ''}
  <g clip-path="url(#bar)">${seg}</g>
  ${legend}
  <rect x="32" y="854" width="936" height="82" rx="41" fill="none" stroke="${P.cream}" stroke-width="3"/>
  ${M(72, 901, 14, P.cream, 'Your coding persona')}
  ${D(928, 910, fit(pName, 520, 44), P.cream, pName, 'text-anchor="end"')}
  ${D(500, 974, 22, '#BDBDBD', pLine, 'text-anchor="middle" letter-spacing="0"')}
  ${heat}
  ${M(34, 1172, 12, P.grey, `github.com/${cfg.login}`)}
  ${M(966, 1172, 12, P.grey, `${a.demo ? 'Demo data · ' : ''}${toLabel}`, 'text-anchor="end"')}`;
  return card(1000, 1200, P.ink, body)
    .replace('</clipPath>', '</clipPath><clipPath id="bar"><rect x="30" y="752" width="940" height="26" rx="13"/></clipPath>');
}

function projects(a) {
  const items = (cfg.featured ?? []).slice(0, 3).map((p, i) => {
    const y = 150 + i * 132;
    const commits = a.commitsByRepo[p.repo.toLowerCase()];
    const meta = commits ? `${p.stack} · ${fmt(commits)} commits in ${a.year}` : p.stack;
    return `
    ${D(50, y + 46, 56, P.aqua, String(i + 1), 'style="font-weight:800"')}
    ${D(110, y + 36, 38, P.cream, p.name)}
    ${D(112, y + 68, 19, P.cream, clip(p.about, 44), 'opacity=".85" letter-spacing="0"')}
    ${M(112, y + 96, 12, P.aqua, clip(meta, 46))}`;
  }).join('');

  const nums = [
    [fmt(a.active), 'Days with commits'],
    [fmt(a.prs), 'Pull requests'],
    [fmt(a.reviews), 'Code reviews'],
    [fmt(a.best.count), a.best.date ? `On ${short(a.best.date)}, your peak day` : 'Your peak day'],
  ].map(([n, l], i) => {
    const y = 178 + i * 108;
    return `${D(586, y + 40, 62, P.cream, n, 'style="font-weight:800"')}${M(590, y + 70, 12, P.cream, l, 'opacity=".8"')}`;
  }).join('');

  const body = `
  ${progress(2, P.cream, '#4E66F0')}
  ${[0, 26, 52, 78].map((d) => `<path d="${stadium(1000, 0, 360 - d * 2, 260 - d * 2)}" fill="none" stroke="#FFFFFF" stroke-opacity="${0.12 + d / 400}" stroke-width="2"/>`).join('')}
  <circle r="8" fill="${P.aqua}"><animateMotion dur="6s" repeatCount="indefinite" path="${stadium(1000, 0, 308, 208)}"/></circle>
  ${M(54, 108, 15, P.cream, 'On repeat · featured projects', 'opacity=".85"')}
  ${M(590, 108, 15, P.cream, 'Your year in numbers', 'opacity=".85"')}
  ${items}
  ${nums}`;
  return card(1000, 640, P.cobalt, body);
}

function career() {
  const row = (y, num, name, right, pill) => {
    const nameW = name.length * 0.5 * 38;
    let p = '';
    if (pill) {
      const pw = pill.text.length * 9 + 34, px = 112 + nameW + 18;
      p = `<rect x="${px.toFixed(1)}" y="${y + 27}" width="${pw.toFixed(1)}" height="28" rx="14" fill="${pill.fill}" stroke="${P.ink}" stroke-width="${pill.stroke ?? 0}"/>${M((px + pw / 2).toFixed(1), y + 46, 12, P.ink, pill.text, 'text-anchor="middle"')}`;
    }
    return `
    ${M(54, y + 48, 14, '#7A766E', num)}
    ${D(110, y + 54, 38, P.ink, name)}
    ${p}
    ${M(946, y + 48, 12, '#4A4741', right, 'text-anchor="end"')}
    <rect x="54" y="${y + 77}" width="892" height="1.5" fill="#CFC9BC"/>`;
  };
  const jobs = cfg.career ?? [], hl = cfg.highlights ?? [];
  let y = 196;
  let body = `
  ${progress(3, P.ink, '#CFC9BC')}
  ${M(54, 100, 15, '#4A4741', 'The journey so far')}
  ${D(50, 162, 56, P.ink, 'Most played, career edition')}
  <rect x="54" y="194" width="892" height="2" fill="${P.ink}"/>`;
  jobs.forEach((c, i) => {
    body += row(y, String(i + 1).padStart(2, '0'), c.name, `${c.role} · ${c.period}`, c.now ? { text: 'Now', fill: P.aqua } : null);
    y += 78;
  });
  if (hl.length) {
    y += 46;
    body += `${M(54, y, 15, '#4A4741', 'Bonus tracks · highlights')}
    <rect x="54" y="${y + 18}" width="892" height="2" fill="${P.ink}"/>`;
    y += 20;
    hl.forEach((h, i) => {
      body += `
    ${M(54, y + 48, 14, '#7A766E', String(i + 1).padStart(2, '0'))}
    ${D(110, y + 54, 38, P.ink, h.name)}
    ${M(946, y + 38, 12, P.ink, h.detail, 'text-anchor="end"')}
    ${M(946, y + 58, 11, '#7A766E', [h.tag, h.period].filter(Boolean).join(' · '), 'text-anchor="end"')}
    <rect x="54" y="${y + 77}" width="892" height="1.5" fill="#CFC9BC"/>`;
      y += 78;
    });
  }
  return card(1000, y + 52, P.cream, body);
}

// ──────────────────────────────── main ────────────────────────────────

const year = cfg.year ?? new Date().getUTCFullYear();
const a = analyse(DEMO ? demo(year) : await live(year));
await loadFonts();
const out = here('./cards/');
await mkdir(out, { recursive: true });
for (const [name, fn] of Object.entries({ hero, stats, projects, career })) {
  await writeFile(new URL(`${name}.svg`, out), fn(a));
}
console.log(`Wrapped ${year}${DEMO ? ' (demo)' : ''}: ${a.total} contributions, ${a.active} active days, streak ${a.longest}, "${personality(a)[0]}".`);
