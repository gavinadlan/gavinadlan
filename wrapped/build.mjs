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

// Silver disco ball: lat/long mirror tiles projected onto a sphere, shaded by a light from the top-left.
function discoBall(cx, cy, r) {
  const rad = (d) => (d * Math.PI) / 180;
  const clamp = (v) => Math.max(-90, Math.min(90, v));
  const L = (() => { const v = [-0.45, 0.55, 0.7], n = Math.hypot(...v); return v.map((x) => x / n); })();
  const pt = (lat, lon) => [cx + r * Math.cos(rad(lat)) * Math.sin(rad(clamp(lon))), cy - r * Math.sin(rad(lat))];
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // The mirror pattern repeats every 10° of longitude, so sliding every tile 10° and
  // looping gives a seamless spin. Each frame moves the tiles 2°.
  const offsets = [0, 2, 4, 6, 8, 10];
  const tiles = [];
  let glint = 0;
  for (let lat = -90; lat < 90; lat += 10) {
    for (let lon = -100; lon < 90; lon += 10) {
      const jitter = (rnd() - 0.5) * 60;
      const frames = offsets.map((o) => {
        const l0 = lon + o, l1 = lon + 10 + o;
        const mLat = rad(lat + 5), mLon = rad(clamp((clamp(l0) + clamp(l1)) / 2));
        const n = [Math.cos(mLat) * Math.sin(mLon), Math.sin(mLat), Math.cos(mLat) * Math.cos(mLon)];
        const dot = Math.max(0, n[0] * L[0] + n[1] * L[1] + n[2] * L[2]);
        const g = Math.round(Math.max(40, Math.min(245, 70 + 150 * dot + jitter)));
        const pts = [pt(lat, l0), pt(lat, l1), pt(lat + 10, l1), pt(lat + 10, l0)]
          .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
        return { pts, fill: `rgb(${g},${g},${Math.min(255, g + 8)})`, dot };
      });
      const tw = frames[0].dot > 0.4 && rnd() < 0.1;
      tiles.push(`<polygon points="${frames[0].pts}" fill="${frames[0].fill}" stroke="#1B1B1F" stroke-width=".8"${tw ? ` class="tw" style="animation-delay:${((glint++ * 0.37) % 2.4).toFixed(2)}s"` : ''}><animate attributeName="points" dur="1.1s" repeatCount="indefinite" values="${frames.map((f) => f.pts).join(';')}"/><animate attributeName="fill" dur="1.1s" repeatCount="indefinite" values="${frames.map((f) => f.fill).join(';')}"/></polygon>`);
    }
  }
  return `
  <line x1="${cx}" y1="0" x2="${cx}" y2="${cy - r - 14}" stroke="#8C8C94" stroke-width="2"/>
  <rect x="${cx - 12}" y="${cy - r - 18}" width="24" height="16" rx="3" fill="#B9B9C2"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="#2A2A30"/>
  <g clip-path="url(#ball)">${tiles.join('')}</g>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#sheen)"/>
  <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#000" stroke-opacity=".35" stroke-width="2"/>`;
}

// Four-point glare star.
const star = (cx, cy, r, fill, delay) => `<path class="st" style="animation-delay:${delay}s" d="M${cx} ${cy - r} C${cx + r * 0.12} ${cy - r * 0.12} ${cx + r * 0.12} ${cy - r * 0.12} ${cx + r} ${cy} C${cx + r * 0.12} ${cy + r * 0.12} ${cx + r * 0.12} ${cy + r * 0.12} ${cx} ${cy + r} C${cx - r * 0.12} ${cy + r * 0.12} ${cx - r * 0.12} ${cy + r * 0.12} ${cx - r} ${cy} C${cx - r * 0.12} ${cy - r * 0.12} ${cx - r * 0.12} ${cy - r * 0.12} ${cx} ${cy - r} Z" fill="${fill}"/>`;

function hero(a) {
  const cx = 805, cy = 250, r = 150;
  const beam = (angle, color, len, spread, delay) =>
    `<polygon class="bm" style="animation-delay:${delay}s" points="${cx},${cy} ${cx + len * Math.cos(((angle - spread) * Math.PI) / 180)},${cy + len * Math.sin(((angle - spread) * Math.PI) / 180)} ${cx + len * Math.cos(((angle + spread) * Math.PI) / 180)},${cy + len * Math.sin(((angle + spread) * Math.PI) / 180)}" fill="url(#beam-${color})"/>`;
  let seed = 9;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const spots = Array.from({ length: 34 }, (_, i) => {
    const x = 560 + rnd() * 430, y = 40 + rnd() * 470;
    if (Math.hypot(x - cx, y - cy) < r + 18) return '';
    const c = [P.aqua, P.pink, P.cream][i % 3];
    return `<circle class="sp" style="animation-delay:${(rnd() * 3).toFixed(2)}s" cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${(2 + rnd() * 4).toFixed(1)}" fill="${c}"/>`;
  }).join('');
  const body = `
  ${beam(40, 'aqua', 460, 9, 0)}
  ${beam(95, 'pink', 420, 7, 1.2)}
  ${beam(122, 'cream', 360, 6, 2.1)}
  ${beam(-25, 'pink', 380, 6, 0.6)}
  ${spots}
  <g class="sway">${discoBall(cx, cy, r)}${star(cx - 78, cy - 70, 34, '#FFFFFF', 0)}${star(cx + 60, cy + 40, 18, '#FFFFFF', 1.1)}</g>
  ${star(930, 70, 30, P.cream, 0.5)}
  ${star(640, 120, 20, P.aqua, 1.6)}
  ${star(700, 450, 24, P.pink, 0.9)}
  ${progress(0, P.cream, '#3A3A3A')}
  ${M(54, 100, 16, P.aqua, `@${cfg.login} · year in code`)}
  ${D(48, 205, 108, P.cream, `${cfg.displayName}\u2019s`)}
  ${D(48, 310, 108, P.aqua, String(a.year))}
  ${D(48, 415, 108, P.cream, 'Wrapped')}
  ${D(54, 472, 24, '#BDBDBD', cfg.tagline, 'letter-spacing="0"')}`;
  const grad = (id, color) => `<radialGradient id="beam-${id}" cx="${cx}" cy="${cy}" r="460" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${color}" stop-opacity=".55"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
  return card(1000, 520, P.ink, body, `
  .sway { transform-origin: ${cx}px 0px; animation: sway 6s ease-in-out infinite; }
  @keyframes sway { 0%,100% { transform: rotate(-2.5deg); } 50% { transform: rotate(2.5deg); } }
  .tw { animation: tw 2.4s ease-in-out infinite; }
  @keyframes tw { 0%,70%,100% { fill-opacity: 1; } 80% { fill: #FFFFFF; } }
  .sp { animation: sp 3s ease-in-out infinite; }
  .st { transform-box: fill-box; transform-origin: center; animation: st 2.6s ease-in-out infinite; }
  @keyframes st { 0%,100% { transform: scale(.35) rotate(0deg); opacity: .4; } 50% { transform: scale(1) rotate(45deg); opacity: 1; } }
  @keyframes sp { 0%,100% { opacity: .15; } 50% { opacity: 1; } }
  .bm { animation: bm 4s ease-in-out infinite; }
  @keyframes bm { 0%,100% { opacity: .35; } 50% { opacity: 1; } }`)
    .replace('</clipPath>', `</clipPath>${grad('aqua', P.aqua)}${grad('pink', P.pink)}${grad('cream', P.cream)}
    <clipPath id="ball"><circle cx="${cx}" cy="${cy}" r="${r}"/></clipPath>
    <radialGradient id="sheen" cx=".32" cy=".28" r=".75"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".55"/><stop offset=".35" stop-color="#FFFFFF" stop-opacity=".08"/><stop offset="1" stop-color="#000000" stop-opacity=".45"/></radialGradient>`);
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
    ${D(x + 24, 568, fit(big, 238, 100, 0.6), color, big)}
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
    const r = `<rect x="${lx}" y="806" width="13" height="13" rx="3" fill="${segColors[i]}"/>${M(lx + 22, 818, 13, P.ink, label)}`;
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
    return `<circle cx="${(30 + col * cell + sz / 2).toFixed(1)}" cy="${(1000 + row * cell + sz / 2).toFixed(1)}" r="${(sz / 2).toFixed(1)}" fill="${lv ? P.cobalt : '#E2DCCF'}" ${lv ? `opacity="${lv}"` : ''}/>`;
  }).join('');

  const [pName, pLine] = personality(a);
  const toLabel = `1 Jan to ${short(a.to.toISOString().slice(0, 10))} ${a.year}`;

  const body = `
  ${progress(1, P.ink, '#CFC9BC')}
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
  ${star(928, 446, 24, P.aqua, 0)}
  ${M(34, 724, 15, P.ink, 'Your top genres')}
  ${a.langs[0] ? D(966, 728, 46, P.ink, a.langs[0].name, 'text-anchor="end"') : ''}
  <g clip-path="url(#bar)">${seg}</g>
  ${legend}
  <rect x="32" y="854" width="936" height="82" rx="41" fill="none" stroke="${P.ink}" stroke-width="3"/>
  ${M(72, 901, 14, P.ink, 'Your coding persona')}
  ${D(928, 910, fit(pName, 520, 44), P.ink, pName, 'text-anchor="end"')}
  ${D(500, 974, 22, '#4A4741', pLine, 'text-anchor="middle" letter-spacing="0"')}
  ${heat}
  ${M(34, 1172, 12, '#7A766E', `github.com/${cfg.login}`)}
  ${M(966, 1172, 12, '#7A766E', `${a.demo ? 'Demo data · ' : ''}${toLabel}`, 'text-anchor="end"')}`;
  return card(1000, 1200, P.cream, body)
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

// ─────────────────────────────── buttons ──────────────────────────────
// Link buttons for the bottom of the README. Simple line icons drawn here (24×24 grid).
const ICONS = {
  linkedin: `<rect x="3" y="3" width="18" height="18" rx="4" fill="none" stroke="currentColor" stroke-width="2"/><rect x="7" y="10" width="2.4" height="7" rx="1" fill="currentColor"/><circle cx="8.2" cy="7.2" r="1.4" fill="currentColor"/><path d="M11.5 17v-7h2.3v1.1c.5-.8 1.4-1.3 2.5-1.3 1.9 0 2.7 1.2 2.7 3.2V17h-2.4v-3.6c0-1-.3-1.6-1.2-1.6s-1.5.7-1.5 1.7V17z" fill="currentColor"/>`,
  website: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><ellipse cx="12" cy="12" rx="4" ry="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3.5 9h17M3.5 15h17" stroke="currentColor" stroke-width="2"/>`,
  instagram: `<rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="7" r="1.3" fill="currentColor"/>`,
  x: `<path d="M5 4.5h3.6L19 19.5h-3.6z" fill="currentColor"/><path d="M18.4 4.5 13.3 10.3M10.7 13.7 5.6 19.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  email: `<rect x="3" y="5.5" width="18" height="13" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m4 7.5 8 6 8-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>`,
};

function button(icon, label) {
  const W = 220, H = 64;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs><style>${FONTS}
  .m { font-family: 'WM', 'JetBrains Mono', ui-monospace, Menlo, monospace; font-weight: 500; letter-spacing: 0.14em; }
</style></defs>
<rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="${(H - 2) / 2}" fill="${P.ink}" stroke="#34343A" stroke-width="2"/>
<circle cx="32" cy="32" r="22" fill="${P.aqua}"/>
<g transform="translate(20 20)" color="${P.ink}">${ICONS[icon]}</g>
<text class="m" x="68" y="38" font-size="15" fill="${P.cream}">${esc(label.toUpperCase())}</text>
</svg>`;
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
for (const [icon, label] of [['linkedin', 'LinkedIn'], ['website', 'Website'], ['instagram', 'Instagram'], ['x', 'X / Twitter'], ['email', 'Email']]) {
  await writeFile(new URL(`btn-${icon}.svg`, out), button(icon, label));
}
console.log(`Wrapped ${year}${DEMO ? ' (demo)' : ''}: ${a.total} contributions, ${a.active} active days, streak ${a.longest}, "${personality(a)[0]}".`);
