// Recette automatique du « Défi par cœur » (sur le site en ligne par défaut).
// Usage : node tests/par-coeur.cjs [url]   (captures dans captures/)
const { chromium } = require('playwright');
const fs = require('fs');

const URL = process.argv[2] || 'https://lechampdelaurore-boop.github.io/tables-en-cartes/';
const SIZES = [[320, 568], [360, 640], [375, 667], [390, 664], [390, 844], [412, 780], [430, 932]];
const results = [];
const ok = (name, cond, detail) => { results.push([name, !!cond, detail || '']); console.log((cond ? '✅ ' : '❌ ') + name + (detail ? ' (' + detail + ')' : '')); };

async function waitLive() {
  if (!URL.startsWith('https://lechampdelaurore-boop.github.io')) return;
  const expected = (fs.readFileSync('sw.js', 'utf8').match(/tables-en-cartes-v\d+/) || [])[0];
  for (let i = 0; ; i++) {
    const live = await fetch(URL + 'sw.js?nocache=' + Date.now()).then(r => r.text()).catch(() => '');
    if (live.includes(expected)) { console.log('Version en ligne : ' + expected); return; }
    if (i >= 18) { console.log('Version en ligne différente de ' + expected + ' après 3 min'); process.exit(1); }
    await new Promise(r => setTimeout(r, 10000));
  }
}

async function open(browser, prefs, size) {
  const [w, h] = size || [390, 844];
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|goatcounter/i.test(m.text())) page.errors.push(m.text()); });
  await page.addInitScript(p => { if (!sessionStorage.getItem('init')) { localStorage.clear(); localStorage.setItem('tec-prefs', JSON.stringify(p)); sessionStorage.setItem('init', '1'); } }, prefs);
  await page.goto(URL + '?nocache=' + Date.now());
  return page;
}
const state = page => page.evaluate(() => ({
  q: document.querySelector('#q').textContent, tag: document.querySelector('#tag').textContent,
  count: document.querySelector('#count').textContent, fb: document.querySelector('#feedback').textContent,
  over: document.documentElement.scrollHeight - window.innerHeight
}));
const answer = q => { const m = q.match(/(\d+) × (\d+)/); return +m[1] * +m[2]; };
async function type(page, n) { for (const d of String(n)) await page.click(`[data-key="${d}"]`); await page.click('[data-key="ok"]'); }
const flipped = (q) => q.split(' × ').reverse().join(' × ');

(async () => {
  await waitLive();
  fs.mkdirSync('captures', { recursive: true });
  const browser = await chromium.launch();
  const base = { mode: 'coeur', tables: [6, 7, 8, 9], kind: 'mul', mix: false, fx: false, coeurSec: 5, coeurNb: 5 };

  // R1 : réglages
  let page = await open(browser, Object.assign({}, base, { coeurSec: 12, coeurNb: 20, mode: 'type' }));
  ok('R1 réglages cachés hors du mode', await page.isHidden('#coeurSet'));
  await page.click('label[for="timed"]').catch(() => {});
  await page.click('#modeCoeur + span');
  ok('R1 réglages visibles, chrono caché', await page.isVisible('#coeurSet') && await page.isHidden('#timedRow'));
  ok('R1 défauts 12 s et 20', (await page.textContent('#secVal')) === '12 s' && (await page.textContent('#nbVal')) === '20');
  for (let i = 0; i < 20; i++) await page.click('[data-stp="coeurSec"][data-d="1"]', { force: true });
  for (let i = 0; i < 20; i++) await page.click('[data-stp="coeurNb"][data-d="-5"]', { force: true });
  ok('R1 bornes 20 s et 5', (await page.textContent('#secVal')) === '20 s' && (await page.textContent('#nbVal')) === '5');
  for (let i = 0; i < 20; i++) await page.click('[data-stp="coeurSec"][data-d="-1"]', { force: true });
  for (let i = 0; i < 20; i++) await page.click('[data-stp="coeurNb"][data-d="5"]', { force: true });
  ok('R1 bornes 5 s et 50', (await page.textContent('#secVal')) === '5 s' && (await page.textContent('#nbVal')) === '50');
  await page.reload();
  ok('R1 gardé après rechargement', (await page.textContent('#secVal')) === '5 s' && (await page.textContent('#nbVal')) === '50' && await page.isChecked('#modeCoeur'));
  await page.screenshot({ path: 'captures/coeur-reglages.png', fullPage: true });
  ok('R1 pas d\'erreur console', !page.errors.length, page.errors.join(' | '));
  await page.close();

  // R2 à R6 : une partie de 5 questions (5 s)
  page = await open(browser, base);
  await page.click('#startBtn');
  await page.click('[data-act="go"]');
  let s = await state(page);
  ok('R5 compteur au départ', s.count.includes('1 sur 5'), s.count);
  const q1 = s.q;
  const t0 = Date.now();
  await page.waitForFunction(() => /Temps écoulé/.test(document.querySelector('#feedback').textContent), null, { timeout: 8000 });
  const dt = (Date.now() - t0) / 1000;
  ok('R2 temps écoulé en 5 s', dt > 4.6 && dt < 5.6, dt.toFixed(2) + ' s');
  s = await state(page);
  ok('R2 bonne réponse affichée', s.fb.includes(q1 + ' = ' + answer(q1)), s.fb);
  await page.screenshot({ path: 'captures/coeur-temps-ecoule.png' });
  await page.click('[data-act="next"]');
  // Répétitions
  s = await state(page);
  let m = s.tag.match(/Encore une fois · 1 sur (\d)/);
  ok('R3 répétitions 3 à 5', m && +m[1] >= 3 && +m[1] <= 5, s.tag);
  const n1 = m ? +m[1] : 3;
  let prev = q1, alt = true, still = true;
  for (let i = 1; i <= n1; i++) {
    s = await state(page);
    if (s.q !== flipped(prev)) alt = false;
    if (!s.count.includes('1 sur 5')) still = false;
    prev = s.q;
    if (i === 1) await page.screenshot({ path: 'captures/coeur-repetition.png' });
    await type(page, answer(s.q));
    await page.waitForTimeout(800);
  }
  ok('R3 alterne le sens, en commençant par l\'autre', alt);
  ok('R3 compteur immobile pendant les répétitions', still);
  s = await state(page);
  ok('R5 question 2 après les répétitions', s.count.includes('2 sur 5') && !/Encore/.test(s.tag), s.count + ' / ' + s.tag);
  const q2 = s.q;
  ok('R5 jamais deux fois la même opération à la suite', q2 !== q1 && q2 !== flipped(q1));
  // Q2 : mauvaise réponse, puis erreur pendant la 2e répétition
  await type(page, answer(q2) + 1);
  await page.waitForTimeout(300);
  s = await state(page);
  ok('R2 mauvaise réponse : bonne réponse affichée', s.fb.includes(q2 + ' = ' + answer(q2)), s.fb);
  await page.click('[data-act="next"]');
  s = await state(page);
  await type(page, answer(s.q)); await page.waitForTimeout(800);
  s = await state(page);
  ok('R4 2e répétition', /Encore une fois · 2 sur/.test(s.tag), s.tag);
  const before = s.q;
  await type(page, answer(s.q) + 1); await page.waitForTimeout(300);
  await page.click('[data-act="next"]');
  s = await state(page);
  m = s.tag.match(/Encore une fois · 1 sur (\d)/);
  ok('R4 erreur en répétition : on recommence', !!m && s.q === flipped(before), s.tag + ' ' + s.q);
  for (let i = 1; i <= (m ? +m[1] : 3); i++) { s = await state(page); await type(page, answer(s.q)); await page.waitForTimeout(800); }
  s = await state(page);
  ok('R5 question 3', s.count.includes('3 sur 5') && !/Encore/.test(s.tag), s.count);
  const q3 = s.q;
  await type(page, answer(q3));
  await page.waitForTimeout(900);
  for (let i = 4; i <= 5; i++) { s = await state(page); await type(page, answer(s.q)); await page.waitForTimeout(900); }
  ok('R5 fin après 5 questions nouvelles', await page.isVisible('#done'));
  const doneText = await page.textContent('#doneText');
  ok('Bilan « 3 sur 5 par cœur du premier coup »', doneText.includes('3 sur 5 par cœur du premier coup'), doneText);
  ok('Bilan 2 cartes à retravailler', (await page.$$eval('#misses li', l => l.length)) === 2);
  await page.screenshot({ path: 'captures/coeur-bilan.png', fullPage: true });
  const prog = await page.evaluate(() => JSON.parse(localStorage.getItem('tec-prog')));
  const key = q => { const [a, b] = q.split(' × ').map(Number); return Math.min(a, b) + 'x' + Math.max(a, b); };
  ok('R6 ratée puis répétée : reste à travailler', prog[key(q1)] && prog[key(q1)].streak === 0 && prog[key(q1)].miss === 1, JSON.stringify(prog[key(q1)]));
  ok('R6 réussie du premier coup : 1 bonne réponse', prog[key(q3)] && prog[key(q3)].streak === 1, JSON.stringify(prog[key(q3)]));
  await page.click('#againMiss');
  ok('Revoir les cartes ratées : 2 questions', (await page.textContent('#count')).includes('0 sur 2'));
  ok('R2-R6 pas d\'erreur console', !page.errors.length, page.errors.join(' | '));
  await page.close();

  // R7 : écran caché pendant une question
  page = await open(browser, base);
  await page.click('#startBtn');
  await page.click('[data-act="go"]');
  await page.waitForTimeout(3000);
  const vis = v => page.evaluate(v => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
  await vis('hidden');
  await page.waitForTimeout(4000);
  await vis('visible');
  await page.waitForTimeout(3000);
  s = await state(page);
  ok('R7 pas compté faux pendant que l\'écran est caché', !/Temps écoulé/.test(s.fb) && s.count.includes('1 sur 5'), s.fb);
  await page.waitForTimeout(2500);
  s = await state(page);
  ok('R7 la question est repartie de zéro', /Temps écoulé/.test(s.fb), s.fb);
  await page.close();

  // R8 : tailles téléphone, clair et sombre
  const lines = ['| Écran | Thème | Question | Après erreur |', '|---|---|---|---|'];
  for (const scheme of ['light', 'dark']) {
    for (const size of SIZES) {
      page = await open(browser, Object.assign({}, base, { coeurSec: 20 }), size);
      await page.emulateMedia({ colorScheme: scheme });
      await page.click('#startBtn');
      await page.click('[data-act="go"]');
      await page.waitForTimeout(300);
      const a = (await state(page)).over;
      const bar = await page.evaluate(() => { const r = document.querySelector('#qbar').getBoundingClientRect(); return r.height > 0 && r.bottom <= window.innerHeight; });
      await page.screenshot({ path: `captures/coeur-${size[0]}x${size[1]}-${scheme}.png` });
      await type(page, 1);
      await page.waitForTimeout(700);
      const b = (await state(page)).over;
      const hs = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const cell = d => (d > 0 ? `❌ dépasse de ${d} px` : '✅');
      lines.push(`| ${size[0]}×${size[1]} | ${scheme === 'dark' ? 'sombre' : 'clair'} | ${cell(a)}${bar ? '' : ' ❌ barre'} | ${cell(b)}${hs > 0 ? ' ❌ large' : ''} |`);
      ok(`R8 ${size[0]}×${size[1]} ${scheme}`, a <= 0 && b <= 0 && bar && hs <= 0 && !page.errors.length, page.errors.join(' | '));
      await page.close();
    }
  }
  await browser.close();
  const failed = results.filter(r => !r[1]);
  const report = lines.join('\n') + '\n\n' + results.map(r => (r[1] ? '✅ ' : '❌ ') + r[0] + (r[2] ? ' (' + r[2] + ')' : '')).join('\n');
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '## Défi par cœur (site en ligne)\n\n' + report + '\n');
  console.log(failed.length ? failed.length + ' échec(s)' : 'Tout est vert');
  process.exit(failed.length ? 1 : 0);
})();
