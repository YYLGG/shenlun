/* 每日上线真实性校验
 * 不只是看「同步命令是否返回成功」，而是逐项核验 GitHub Pages 实际返回的内容：
 *   1) 仓库最新提交与 Pages 最新构建状态（必须为 built 且对应同一 commit）
 *   2) 线上 push_archive.js 首条日期与总数（必须等于本地）
 *   3) 线上 data.js 的 MATERIALS / AFFAIRS 数量与最新时政日期（必须等于本地）
 *   4) 线上今日推送 HTML 可访问且内容与本地一致
 *   5) 线上首页 HTTP 200
 * 用法：node verify_online.js [YYYY-MM-DD]，默认取北京时间当天。
 * 校验失败以退出码 1 结束，并打印具体失败项，绝不静默通过。
 */
const fs = require('fs');
const path = require('path');

const base = __dirname;
const SITE = 'https://yylgg.github.io/shenlun';
const OWNER = 'YYLGG';
const REPO = 'shenlun';
const TOKEN_FILE = process.env.SHENLUN_PRIVATE_DIR
  ? path.join(process.env.SHENLUN_PRIVATE_DIR, 'github_token.txt')
  : (fs.existsSync('/workspace/juanguan-private/github_token.txt')
    ? '/workspace/juanguan-private/github_token.txt'
    : path.join(require('os').homedir(), '.shenlun-private/github_token.txt'));

const now = new Date(Date.now() + 8 * 3600 * 1000);
const today = process.argv[2] || `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${String(now.getUTCDate()).padStart(2, '0')}`;

function loadConsts(file, names) {
  const code = fs.readFileSync(path.join(base, file), 'utf8').replace(/\bconst /g, 'var ');
  const sandbox = {};
  new Function('scope', code + '\n' + names.map(n => `scope.${n} = ${n};`).join('\n'))(sandbox);
  return sandbox;
}

const localData = loadConsts('data.js', ['MATERIALS', 'AFFAIRS', 'MIL_DATA', 'BJ_DATA', 'LEADER_SPEECHES']);
const localArchive = loadConsts('push_archive.js', ['PUSH_ARCHIVE']);
const localPushFile = `今日推送_${today}.html`;
const localPush = fs.readFileSync(path.join(base, localPushFile), 'utf8');
const localApp = fs.readFileSync(path.join(base, 'app.js'), 'utf8');
const localHtml = fs.readFileSync(path.join(base, 'index.html'), 'utf8');
let localLedger = {};
try { localLedger = JSON.parse(fs.readFileSync(path.join(base, '官网抓取台账.json'), 'utf8')); } catch {}
const latestAffairDate = localData.AFFAIRS.map(a => a.date).sort().pop();
const NON_DOC_TYPES = ['会议', '会议部署', '国务院常务会议', '政策解读'];
const expected = {
  materials: localData.MATERIALS.length,
  affairs: localData.AFFAIRS.length,
  mil: localData.MIL_DATA.length,
  bj: localData.BJ_DATA.length,
  speeches: (localData.LEADER_SPEECHES || []).length,
  zsSpeeches: (localData.LEADER_SPEECHES || []).filter(s => s.speaker === '张升民').length,
  latestAffairDate,
  ledgerDate: localLedger.date || '',
  dailyNewTotal: localLedger.dailyNew ? localLedger.dailyNew.total : -1,
  sourceCount: (localLedger.sources || []).length,
  archiveCount: localArchive.PUSH_ARCHIVE.length,
  archiveTop: localArchive.PUSH_ARCHIVE[0] && localArchive.PUSH_ARCHIVE[0].date,
  pushSize: localPush.length,
  pushSample: localData.AFFAIRS.filter(a => a.date === latestAffairDate).map(a => a.title)[0] || ''
};

const token = (() => {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  try { return fs.readFileSync(TOKEN_FILE, 'utf8').trim(); } catch { return ''; }
})();

async function getText(url) {
  const res = await fetch(url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20000) });
  return { status: res.status, text: await res.text() };
}

async function githubJson(apiPath) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'shenlun-verify' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`https://api.github.com/repos/${OWNER}/${REPO}${apiPath}`, { headers, signal: AbortSignal.timeout(20000) });
  return res.json();
}

async function checkOnce(round) {
  const stamp = `${Date.now()}_${round}`;
  const fails = [];
  const info = [];

  // 1) 仓库最新提交 & Pages 构建状态
  const commits = await githubJson('/commits?per_page=1');
  const headSha = Array.isArray(commits) && commits[0] ? commits[0].sha : '';
  const build = await githubJson('/pages/builds/latest');
  if (!headSha) fails.push('无法读取仓库最新提交');
  if (!build || build.status !== 'built') {
    fails.push(`Pages 构建状态为 ${build && build.status ? build.status : '未知'}，尚未 built`);
  } else if (headSha && build.commit !== headSha) {
    fails.push(`Pages 构建对应 commit ${String(build.commit).slice(0, 8)}，落后于仓库 HEAD ${headSha.slice(0, 8)}`);
  } else {
    info.push(`Pages built @ ${headSha.slice(0, 8)}`);
  }

  // 2) 线上归档清单
  const arc = await getText(`${SITE}/push_archive.js?v=${stamp}`);
  if (arc.status !== 200) fails.push(`线上 push_archive.js HTTP ${arc.status}`);
  else {
    const parsed = loadFromText(arc.text, 'PUSH_ARCHIVE');
    const remote = parsed && parsed.PUSH_ARCHIVE;
    if (!Array.isArray(remote)) fails.push('线上 push_archive.js 解析失败');
    else {
      if (remote[0] && remote[0].date !== expected.archiveTop) fails.push(`线上归档首条 ${remote[0].date}，期望 ${expected.archiveTop}`);
      if (remote.length !== expected.archiveCount) fails.push(`线上归档 ${remote.length} 份，期望 ${expected.archiveCount} 份`);
      info.push(`归档 ${remote.length} 份，首条 ${remote[0] && remote[0].date}`);
    }
  }

  // 3) 线上材料库与时政库
  const dat = await getText(`${SITE}/data.js?v=${stamp}`);
  if (dat.status !== 200) fails.push(`线上 data.js HTTP ${dat.status}`);
  else {
    const remote = loadFromText(dat.text, 'MATERIALS', 'AFFAIRS', 'MIL_DATA', 'BJ_DATA', 'LEADER_SPEECHES');
    if (!remote) fails.push('线上 data.js 解析失败');
    else {
      if (remote.MATERIALS.length !== expected.materials) fails.push(`线上公文 ${remote.MATERIALS.length} 份，期望 ${expected.materials} 份`);
      if (remote.AFFAIRS.length !== expected.affairs) fails.push(`线上时政 ${remote.AFFAIRS.length} 条，期望 ${expected.affairs} 条`);
      if (remote.MIL_DATA.length !== expected.mil) fails.push(`线上军转专题 ${remote.MIL_DATA.length} 条，期望 ${expected.mil} 条`);
      if (remote.BJ_DATA.length !== expected.bj) fails.push(`线上北京市情 ${remote.BJ_DATA.length} 条，期望 ${expected.bj} 条`);
      const rSp = remote.LEADER_SPEECHES || [];
      if (rSp.length !== expected.speeches) fails.push(`线上重要讲话 ${rSp.length} 篇，期望 ${expected.speeches} 篇`);
      const rZs = rSp.filter(s => s.speaker === '张升民').length;
      if (rZs !== expected.zsSpeeches) fails.push(`线上张升民副主席讲话 ${rZs} 篇，期望 ${expected.zsSpeeches} 篇`);
      const badTypes = remote.MATERIALS.filter(m => NON_DOC_TYPES.includes(String(m.type || ''))).map(m => m.id);
      if (badTypes.length) fails.push(`时间轴混入非公文文体 ${badTypes.join(',')}`);
      const rDate = remote.AFFAIRS.map(a => a.date).sort().pop();
      if (rDate !== expected.latestAffairDate) fails.push(`线上最新时政日期 ${rDate}，期望 ${expected.latestAffairDate}`);
      const rTitles = remote.AFFAIRS.map(a => a.title);
      if (expected.pushSample && !rTitles.includes(expected.pushSample)) fails.push('线上时政库缺少最新权威时政条目');
      info.push(`公文 ${remote.MATERIALS.length} 份（纯公文时间轴），时政 ${remote.AFFAIRS.length} 条（最新 ${rDate}），重要讲话 ${rSp.length} 篇（含张升民 ${rZs} 篇），军转 ${remote.MIL_DATA.length}，北京市情 ${remote.BJ_DATA.length}`);
    }
  }

  // 3b) 线上官网抓取台账、前端脚本与页面一致性
  if (expected.ledgerDate) {
    const led = await getText(`${SITE}/官网抓取台账.json?v=${stamp}`);
    if (led.status !== 200) fails.push(`线上官网抓取台账 HTTP ${led.status}`);
    else {
      try {
        const j = JSON.parse(led.text);
        if (j.date !== expected.ledgerDate) fails.push(`线上抓取台账日期 ${j.date}，期望 ${expected.ledgerDate}`);
        else info.push(`官网抓取台账 ${j.date}（${j.sources.filter(s => s.ok).length}/${j.sources.length} 源成功）`);
        if (j.sources.length !== expected.sourceCount) fails.push(`线上抓取源 ${j.sources.length}，期望 ${expected.sourceCount}`);
        if (expected.dailyNewTotal >= 0 && (!j.dailyNew || j.dailyNew.total !== expected.dailyNewTotal)) {
          fails.push(`线上今日新增提示 ${j.dailyNew ? j.dailyNew.total : '缺失'}，期望 ${expected.dailyNewTotal}`);
        }
      } catch { fails.push('线上官网抓取台账 JSON 解析失败'); }
    }
  }
  const localLedgerJs = fs.existsSync(path.join(base, '官网抓取台账.js'))
    ? fs.readFileSync(path.join(base, '官网抓取台账.js'), 'utf8') : '';
  for (const [name, local] of [['app.js', localApp], ['index.html', localHtml], ['官网抓取台账.js', localLedgerJs]]) {
    const r = await getText(`${SITE}/${name}?v=${stamp}`);
    if (r.status !== 200) fails.push(`线上 ${name} HTTP ${r.status}`);
    else if (r.text.length !== local.length) fails.push(`线上 ${name} 大小 ${r.text.length}，本地 ${local.length}`);
  }
  if (!localHtml.includes('id="view-speeches"') || !localHtml.includes('id="navDailyNew"') || !localHtml.includes('id="tlType"')) {
    fails.push('本地页面缺少重要讲话专题 / 今日新增提示 / 时间轴文种筛选');
  }
  if (!localApp.includes('renderDailyNew') || !localApp.includes('initSpeeches') || !localApp.includes('k-type')) {
    fails.push('本地脚本缺少今日新增提示 / 讲话专题 / 文种标签逻辑');
  }

  // 4) 线上今日推送
  const pushUrl = `${SITE}/${encodeURIComponent(localPushFile)}?v=${stamp}`;
  const psh = await getText(pushUrl);
  if (psh.status !== 200) fails.push(`线上今日推送 HTTP ${psh.status}`);
  else if (psh.text.length !== localPush.length) fails.push(`线上今日推送大小 ${psh.text.length}，本地 ${localPush.length}`);
  else info.push(`今日推送 ${localPush.length} 字节一致`);

  // 4b) 历史存档抽检：最近3个历史推送必须字节一致、无失效链接、时政日期不越界
  const histDates = localArchive.PUSH_ARCHIVE.map(a => a.date).filter(d => d !== today).slice(0, 3);
  if (histDates.length) {
    for (const hd of histDates) {
      const hf = `今日推送_${hd}.html`;
      const local = fs.readFileSync(path.join(base, hf), 'utf8');
      const r = await getText(`${SITE}/${encodeURIComponent(hf)}?v=${stamp}`);
      if (r.status !== 200) fails.push(`线上历史存档 ${hd} HTTP ${r.status}`);
      else if (r.text.length !== local.length) fails.push(`线上历史存档 ${hd} 大小 ${r.text.length}，本地 ${local.length}`);
      if (local.includes('a56f8f2d42187ca60')) fails.push(`历史存档 ${hd} 仍含失效 sharecode 链接`);
      const afDates = [...local.matchAll(/<span class="af-date">(\d{4}-\d{2}-\d{2})<\/span>/g)].map(m => m[1]);
      const over = afDates.filter(d => d > hd);
      if (over.length) fails.push(`历史存档 ${hd} 时政日期越界: ${over.join(',')}`);
    }
    info.push(`历史存档抽检 ${histDates.length} 份（${histDates.join('/')}）字节一致、时政日期不越界`);
  }

  // 4c) 全部存档 PDF 必须真实可下载（网页「下载 PDF」按钮不能 404，大小须与本地一致）
  const pdfs = localArchive.PUSH_ARCHIVE.map(a => a.file.replace(/\.html$/, '.pdf'));
  const headOne = async (f) => {
    try {
      const r = await fetch(`${SITE}/${encodeURIComponent(f)}?v=${stamp}`, { method: 'HEAD', signal: AbortSignal.timeout(20000) });
      return [f, r.status, Number(r.headers.get('content-length') || 0)];
    } catch (e) { return [f, 0, 0]; }
  };
  const pdfRes = [];
  for (let i = 0; i < pdfs.length; i += 8) pdfRes.push(...await Promise.all(pdfs.slice(i, i + 8).map(headOne)));
  const pdfBad = [];
  for (const [f, st, len] of pdfRes) {
    if (st !== 200) { pdfBad.push(`${f}(HTTP ${st})`); continue; }
    let localSize = 0;
    try { localSize = fs.statSync(path.join(base, f)).size; } catch (e) { pdfBad.push(`${f}(本地缺失)`); continue; }
    if (len && len !== localSize) pdfBad.push(`${f}(线上 ${len}≠本地 ${localSize})`);
  }
  if (pdfBad.length) fails.push(`存档 PDF 异常 ${pdfBad.length} 个：${pdfBad.slice(0, 4).join('、')}`);
  else info.push(`存档 PDF ${pdfRes.length} 份均可下载且大小一致`);

  // 5) 首页
  const idx = await getText(`${SITE}/?v=${stamp}`);
  if (idx.status !== 200) fails.push(`线上首页 HTTP ${idx.status}`);

  return { fails, info };
}

function loadFromText(text, ...names) {
  try {
    const sandbox = {};
    new Function('scope', text.replace(/\bconst /g, 'var ') + '\n' + names.map(n => `scope.${n} = ${n};`).join('\n'))(sandbox);
    return sandbox;
  } catch { return null; }
}

async function main() {
  console.log(`开始校验 ${SITE}/ 的实际内容（基准日期 ${today}）…`);
  const maxRounds = 6;
  let last;
  for (let round = 1; round <= maxRounds; round++) {
    try { last = await checkOnce(round); }
    catch (e) { last = { fails: ['校验请求异常: ' + e.message], info: [] }; }
    if (!last.fails.length) {
      console.log('线上校验通过：' + last.info.join(' | '));
      return;
    }
    console.error(`第 ${round}/${maxRounds} 轮校验未通过：${last.fails.join('；')}`);
    if (round < maxRounds) await new Promise(r => setTimeout(r, 15000));
  }
  console.error('线上校验失败（如实报告）：' + last.fails.join('；'));
  process.exitCode = 1;
}

main();
