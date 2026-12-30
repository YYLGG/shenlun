/* 生成"今日推送"HTML：每天一张新报纸——公文只展示当日新入库政策，历史公文由站内搜索查阅 */
const fs = require('fs');
const path = require('path');

const base = __dirname;
const PRIVATE_DIR = process.env.SHENLUN_PRIVATE_DIR
  || (fs.existsSync('/workspace/juanguan-private') ? '/workspace/juanguan-private'
    : (process.env.GITHUB_ACTIONS ? require('os').tmpdir() : require('path').join(require('os').homedir(), '.shenlun-private')));
// 在线完整版公网链接（GitHub Pages 为唯一权威线上地址）
const SHARE_LINK = 'https://yylgg.github.io/shenlun/';

/* ==== 日期参数：node gen_daily.js [YYYY-MM-DD] ====
 * 不传参数：按北京时间当天执行完整链路（抓取→生成→PDF→同步→校验）
 * 传入日期：按截至该日的可见数据回放重建历史存档，不抓取、不同步、不重建归档清单
 */
const argDate = (process.argv[2] || '').trim();
const REPLAY = /^\d{4}-\d{2}-\d{2}$/.test(argDate);
const todayStamp = REPLAY ? argDate : (() => {
  const b = new Date(Date.now() + 8 * 3600 * 1000);
  return `${b.getUTCFullYear()}-${String(b.getUTCMonth() + 1).padStart(2, '0')}-${String(b.getUTCDate()).padStart(2, '0')}`;
})();

/* ==== 当日已完成守卫：主任务已成功产出当日推送与台账时，迟到的兜底任务直接跳过 ====
 * 避免同一天二次抓取覆盖台账（如 12:02 成功 13/13，19:37 二次抓取遇 403 变成 12/13）。
 * 仅作用于正常每日链路；历史回放（传日期参数）与 FORCE_DAILY=1 强制重跑不受影响。
 */
const GUARD_SKIP = !REPLAY && process.env.FORCE_DAILY !== '1' && (() => {
  try {
    const led = JSON.parse(fs.readFileSync(path.join(base, '官网抓取台账.json'), 'utf8'));
    return led.date === todayStamp && fs.existsSync(path.join(base, `今日推送_${todayStamp}.html`));
  } catch (e) { return false; }
})();
if (GUARD_SKIP) {
  console.log(`当日主任务已完成（${todayStamp} 台账与推送均在），跳过重复抓取与生成，保持原台账不变；如需强制重跑请设 FORCE_DAILY=1`);
  process.exit(0);
}

/* ==== 每日第一步：真实访问官方站点抓取最新时政/军转/北京市情，并生成政策候选 ==== */
let fetchInfo = null;
if (REPLAY) {
  console.log('历史存档回放模式：截至', todayStamp, '（不执行官网抓取，不覆盖当日抓取台账）');
} else {
  try {
    const { execFileSync } = require('child_process');
    const fetchOut = execFileSync('node', [path.join(base, 'fetch_official.js')], { encoding: 'utf8', timeout: 300000 });
    console.log(fetchOut.trim());
    try { fetchInfo = JSON.parse(fs.readFileSync(path.join(base, '官网抓取台账.json'), 'utf8')); } catch (e) {}
  } catch (e) {
    const detail = (e.stderr || e.stdout || e.message || '').toString().trim();
    console.error('官网抓取失败（如实报告）:', detail);
    try { fetchInfo = JSON.parse(fs.readFileSync(path.join(base, '官网抓取台账.json'), 'utf8')); } catch (e2) {}
  }
}

let code = fs.readFileSync(path.join(base, 'data.js'), 'utf8').replace(/\bconst /g, 'var ');
(0, eval)(code);

const [y, m, d] = todayStamp.split('-').map(Number);
const weekArr = ['日','一','二','三','四','五','六'];
const week = '星期' + weekArr[new Date(y, m - 1, d).getDay()];

/* 回放时严格排除晚于存档日才出现/发布的金句与拓展日课，保证历史存档不含未来内容 */
const quoteSince = q => {
  const m = q.source.match(/(20\d{2})年(\d{1,2})月(\d{1,2})日/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return /2026/.test(q.source) ? '2026-12-29' : '2000-01-01';
};
const lessonSince = x => x.since || (/(专题拓展|时政拓展问答)/.test(x.badge || '') ? '2026-12-29' : '2000-01-01');
const quotesAvail = REPLAY ? QUOTES.filter(q => quoteSince(q) <= todayStamp) : QUOTES;
const outlineAvail = REPLAY ? OUTLINE_DAYS.filter(x => lessonSince(x) <= todayStamp) : OUTLINE_DAYS;
const qaAvail = REPLAY ? QA_DAYS.filter(x => lessonSince(x) <= todayStamp) : QA_DAYS;

const qi = (d - 1) % quotesAvail.length;
const oi = (d - 1) % outlineAvail.length;
const qai = (d - 1) % qaAvail.length;
const q = quotesAvail[qi];
const o = outlineAvail[oi];
const qa = qaAvail[qai];

/* ==== 当日新增公文：按"入库日期账本"筛选，实现"每天一张新报纸" ==== */
// 今日推送只展示当天新入库的政策；历史公文不再重复出现，改由站内搜索/材料库查阅。
let intakeLedger = {};
// 优先读项目目录内的账本（随文件同步到 GitHub，Actions 环境也能读到），回退私有目录
for (const ledgerPath of [path.join(base, '入库日期.json'), path.join(PRIVATE_DIR, '入库日期.json')]) {
  try { intakeLedger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8')); break; } catch (e) {}
}
const visibleDocs = MATERIALS.filter(mm => (intakeLedger[mm.id] || mm.date) <= todayStamp);
const allDocs = MATERIALS.filter(mm => intakeLedger[mm.id] === todayStamp);
const DOM_ORDER = ['economy','politics','culture','social','eco'];
const grouped = DOM_ORDER.map(key => ({
  key,
  name: DOMAINS.find(dd => dd.key === key).name,
  color: DOMAINS.find(dd => dd.key === key).color,
  docs: allDocs.filter(mm => mm.domain === key).sort((a,b) => a.level - b.level || b.date.localeCompare(a.date))
})).filter(g => g.docs.length > 0);

// 今日精选热点词：按日期偏移取3个
const words = [0,1,2].map(k => HOTWORDS[(d - 1 + k * 7) % HOTWORDS.length]);

const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
/* ==== 时政要闻：严格截至存档日，按发布时间取最新4条 ==== */
const affairsSorted = AFFAIRS.filter(a => a.date <= todayStamp).sort((a,b) => b.date.localeCompare(a.date));
// 每天从最新 8 条里按日期滑动取 4 条，保证每日组合不同、内容换代不重复
const affairsPool = affairsSorted.slice(0, Math.min(8, affairsSorted.length));
const affairsStep = (d - 1) % Math.max(1, affairsPool.length - 3);
const affairsTop = affairsPool.length <= 4
  ? affairsPool.slice(0, 4)
  : [0,1,2,3].map(k => affairsPool[affairsStep + k]);
const AFFAIRS_CAT = { speech:'最新讲话', meeting:'会议决议', media:'权威媒体', current:'时事热点' };
const AFFAIRS_COLOR = { speech:'#9c1c1c', meeting:'#8e44ad', media:'#b8912f', current:'#2c5d8f' };
const affairsHtml = affairsTop.map(a => `
  <div class="affair-item" style="border-left-color:${AFFAIRS_COLOR[a.cat]}">
    <div class="af-meta">
      <span class="af-cat" style="background:${AFFAIRS_COLOR[a.cat]}">${AFFAIRS_CAT[a.cat]}</span>
      <span class="af-date">${esc(a.date)}</span>
    </div>
    <div class="af-title">${esc(a.title)}</div>
    <div class="af-pts">${a.points.map(p => '· ' + esc(p)).join('<br>')}</div>
    <div class="af-use"><b>申论应用：</b>${esc(a.use)}</div>
    <a class="doc-link" href="${esc(a.link.url)}" target="_blank" rel="noopener">${esc(a.link.label)} ↗</a>
  </div>`).join('');

const LEVEL_NAME = { 1: '中央级·中共中央/国务院及部委', 2: '省级·北京市委市政府及部门' };

/* ==== 主题/精神分布统计（用于推送概览） ==== */
const themeStat = THEMES.map(t => ({
  name: t.name,
  value: visibleDocs.filter(mm => (MATERIAL_TAGS[mm.id]?.themes || []).includes(t.key)).length +
         affairsSorted.filter(aa => (AFFAIR_TAGS[aa.id]?.themes || []).includes(t.key)).length
})).sort((a,b) => b.value - a.value);
const spiritStat = SPIRITS.map(sp => ({
  name: sp.name,
  value: visibleDocs.filter(mm => (MATERIAL_TAGS[mm.id]?.spirits || []).includes(sp.key)).length +
         affairsSorted.filter(aa => (AFFAIR_TAGS[aa.id]?.spirits || []).includes(sp.key)).length
})).sort((a,b) => b.value - a.value);
const themeStatHtml = themeStat.map(t => `<span class="stat-chip">${esc(t.name)} <b>${t.value}</b></span>`).join('');
const spiritStatHtml = spiritStat.map(sp => `<span class="stat-chip purple">${esc(sp.name)} <b>${sp.value}</b></span>`).join('');

/* ==== 重要讲话专题：严格截至存档日，习近平主席与张升民副主席分开呈现 ==== */
const speechesAll = (typeof LEADER_SPEECHES !== 'undefined' ? LEADER_SPEECHES : [])
  .filter(s => (intakeLedger[s.id] || s.date) <= todayStamp)
  .sort((a,b) => String(b.date || '').localeCompare(String(a.date || '')));
const speechPick = speaker => speechesAll.find(s => s.speaker === speaker);
const speechHighlight = [speechPick('习近平'), speechPick('张升民')].filter(Boolean);
const speechHtml = speechHighlight.map(s => `
  <div class="affair-item" style="border-left-color:${s.speaker === '张升民' ? '#2c5d8f' : '#9c1c1c'}">
    <div class="af-meta">
      <span class="af-cat" style="background:${s.speaker === '张升民' ? '#2c5d8f' : '#9c1c1c'}">${esc(s.speaker)}${s.speaker === '张升民' ? '副主席' : '主席'}</span>
      <span class="af-cat" style="background:#b8912f">${esc(s.kind)}</span>
      <span class="af-date">${esc(s.date)}</span>
    </div>
    <div class="af-title">${esc(s.title)}</div>
    <div class="af-pts">${s.points.map(p => '· ' + esc(p)).join('<br>')}</div>
    <div class="af-use"><b>申论应用：</b>${esc(s.use)}</div>
    <a class="doc-link" href="${esc(s.link.url)}" target="_blank" rel="noopener">${esc(s.link.label)} ↗</a>
  </div>`).join('');

/* ==== 今日新增醒目提示（回放时按当日入库账本重建，绝不越界） ==== */
const dailyNewCardHtml = (() => {
  let groups = [], note = '';
  if (!REPLAY && fetchInfo && fetchInfo.dailyNew) {
    groups = fetchInfo.dailyNew.groups || [];
    note = fetchInfo.dailyNew.note || '';
  } else {
    const pick = (arr, view) => arr.filter(x => (intakeLedger[x.id] || x.addedDate || x.date) === todayStamp).map(x => ({
      title: x.title, date: x.date || todayStamp, url: x.link && x.link.url || x.url || ''
    }));
    const defs = [
      ['重要讲话', speechesAll.filter(s => s.date === todayStamp)],
      ['公文文件', pick(MATERIALS, 'library')],
      ['时政要闻', pick(AFFAIRS, 'affairs')],
      ['军转特色', pick(MIL_DATA, 'mil')],
      ['北京市情', pick(BJ_DATA, 'bj')]
    ];
    groups = defs.filter(([, arr]) => arr.length).map(([name, arr]) => ({ name, items: arr }));
    if (!REPLAY && speechesAll.length) note = `「重要讲话专题」已收录习近平主席 ${speechesAll.filter(s => s.speaker === '习近平').length} 篇、张升民副主席 ${speechesAll.filter(s => s.speaker === '张升民').length} 篇`;
  }
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  return `
    <div class="doc-overview" style="background:#fff8ee;border-left:4px solid #9c1c1c;padding:10px 12px;border-radius:4px">
      <b>📌 ${REPLAY ? '截至当日' : '今日'}更新提示：${todayStamp} 新增 ${total} 条</b>
      （${groups.map(g => g.name + ' ' + g.items.length).join(' · ') || '当日无新增条目'}）${note ? '<br><b>栏目更新：</b>' + esc(note) : ''}
    </div>
    ${groups.map(g => `<div style="margin-top:10px">
      <div style="font-size:12px;font-weight:700;color:#7d1414;border-bottom:1px solid #ead9b4;padding-bottom:4px">${esc(g.name)} · ${g.items.length} 条</div>
      ${g.items.map(it => `<div style="font-size:11.8px;padding:4px 0;border-bottom:1px dotted #e8e2d8">${esc(it.date)} ${it.url ? `<a href="${esc(it.url)}" target="_blank" rel="noopener" style="color:#9c1c1c">${esc(it.title)} ↗</a>` : esc(it.title)}</div>`).join('')}
    </div>`).join('')}`;
})();

/* ==== 官网抓取台账卡片：让用户直接确认"确实抓了、确实更新了" ==== */
const fetchCardHtml = (() => {
  if (REPLAY) return `<div class="doc-overview">历史存档回放：<b>严格按截至 ${todayStamp} 的已入库公文、已发布时政、当日轮换金句/日课/热点词重建</b>，不含任何晚于该日的内容；在线完整版随时查阅最新动态。</div>`;
  if (!fetchInfo) return '<div class="doc-overview">本次未取得官网抓取台账，请查看脚本报错。</div>';
  const ok = fetchInfo.sources.filter(s => s.ok).length;
  const added = fetchInfo.added || { speeches: [], affairs: [], mil: [], bj: [] };
  const srcRows = fetchInfo.sources.map(s =>
    `<div style="display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px dashed #e8e2d8;font-size:11.5px"><span>${esc(s.name)}</span><span style="color:${s.ok ? '#2c5d8f' : '#9c1c1c'}">${s.ok ? `近7日 ${s.recent} 条 · 最新 ${esc(s.latestDate || '-')}` : '抓取失败：' + esc(s.error || '')}</span></div>`
  ).join('');
  return `
    <div class="doc-overview">抓取时间 <b>${esc(fetchInfo.fetchedAt)}</b>（北京时间） · 官方源 <b>${ok}/${fetchInfo.sources.length}</b> 成功 · 本次增量：重要讲话 <b>${(added.speeches || []).length}</b> 篇、时政 <b>${added.affairs.length}</b> 条、军转专题 <b>${added.mil.length}</b> 条、北京市情 <b>${added.bj.length}</b> 条 · 政策待核实候选 ${(fetchInfo.policyCandidates || []).length} 条</div>
    ${srcRows}
    ${fetchInfo.policyAudit ? `<div style="margin-top:8px;font-size:11.5px;line-height:1.7;color:${fetchInfo.policyAudit.missing ? '#9c1c1c' : '#3a7d55'}"><b>中央政策覆盖审计：</b>中国政府网「最新政策」2026-06-01 以来共 ${fetchInfo.policyAudit.totalSinceJune} 条，已覆盖 ${fetchInfo.policyAudit.covered} 条，待核实 ${fetchInfo.policyAudit.missing} 条。</div>` : ''}
    ${((added.speeches || []).length || added.affairs.length || added.mil.length || added.bj.length) ? `<div style="margin-top:10px;font-size:11.8px;color:#555;line-height:1.8"><b>本次新增条目：</b><br>${[...(added.speeches || []), ...added.affairs, ...added.mil, ...added.bj].map(x => '· ' + esc(x.date + ' ' + x.title)).join('<br>')}</div>` : '<div style="margin-top:8px;font-size:11.5px;color:#999">今日官网无符合口径的新增条目（已核验，未编造）。</div>'}`;
})();

const docGroupsHtml = grouped.map(g => `
  <div class="doc-group">
    <div class="doc-group-hd" style="border-left-color:${g.color}">
      <span class="dg-name" style="color:${g.color}">${esc(g.name)}</span>
      <span class="dg-count">${g.docs.length} 份</span>
    </div>
    ${g.docs.map(mm => `
      <div class="doc-item" style="border-left-color:${g.color}">
        <div class="doc-meta">
          <span class="tag">${esc(LEVEL_NAME[mm.level])}</span>
          <span class="tag type">${esc(mm.type)}</span>
          <span class="tag date">${esc(mm.date)}</span>
        </div>
        <div class="doc-title">${esc(mm.title)}</div>
        <div class="doc-org">发文机关：<b>${esc(mm.org)}</b></div>
        <div class="doc-points">${mm.points.map(p => '· ' + esc(p)).join('<br>')}</div>
        <div class="doc-use"><b>申论应用：</b>${esc(mm.use)}</div>
        ${mm.card ? `<div class="answer-card"><div class="ac-h">答题语言转化卡</div><div><b>${esc(mm.card.lead)}</b></div><div>${mm.card.points.map(p => '· ' + esc(p)).join('<br>')}</div><div>${esc(mm.card.ending)}</div><div>${esc(mm.card.useFor)}</div></div>` : ''}
        <a class="doc-link" href="${esc(mm.link.url)}" target="_blank" rel="noopener">${esc(mm.link.label)} ↗</a>
      </div>`).join('')}
  </div>`).join('');

const html = `<!DOCTYPE html>
<!-- 作者：宇宇爱高高，自主设计，AI辅助编码 -->
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta name="author" content="宇宇爱高高">
<meta name="copyright" content="© 2026 宇宇爱高高">
<meta name="generator" content="WorkBuddy，需求与设计由宇宇爱高高完成">
<title>军转申论·今日推送 ${m}月${d}日</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:"PingFang SC","Microsoft YaHei",sans-serif;background:#f5f2ec;color:#2b2b2b;line-height:1.8;padding:20px}
.wrap{max-width:720px;margin:0 auto}
.hd{background:linear-gradient(135deg,#9c1c1c,#7d1414);color:#fff;border-radius:14px;padding:26px 28px;margin-bottom:16px;position:relative;overflow:hidden}
.hd::after{content:"";position:absolute;right:-30px;top:-30px;width:140px;height:140px;border-radius:50%;background:rgba(255,255,255,.06)}
.hd .kicker{font-size:12px;letter-spacing:3px;opacity:.8}
.hd h1{font-size:24px;margin:6px 0 4px;letter-spacing:1px}
.hd .date{font-size:13px;opacity:.85}
.card{background:#fffdf9;border:1px solid #e8e2d8;border-radius:12px;padding:22px 24px;margin-bottom:14px;box-shadow:0 2px 14px rgba(90,60,30,.07)}
.card h2{font-size:15px;color:#7d1414;display:flex;align-items:center;gap:8px;margin-bottom:14px}
.card h2::before{content:"";width:4px;height:16px;background:#b8912f;border-radius:2px}
.qmark{font-size:52px;color:#d9b64d;line-height:.5;font-family:Georgia,serif;opacity:.55}
.qtext{font-size:18px;line-height:2;font-weight:500;margin:8px 0 12px}
.qsrc{font-size:12px;color:#9c1c1c;border-left:2px solid #b8912f;padding-left:10px}
.quse{font-size:12px;color:#7a5c22;background:#fbf4e6;border-radius:6px;padding:8px 12px;margin-top:12px}
.badge{display:inline-block;font-size:11px;color:#fff;background:#9c1c1c;padding:2px 10px;border-radius:4px;margin-bottom:8px}
.badge.blue{background:#2c5d8f}
.stitle{font-size:16px;font-weight:700;line-height:1.5;margin-bottom:8px}
.sbody{font-size:13px;color:#555;line-height:1.9}
.pts{background:#faf8f3;border-radius:8px;padding:12px 16px;margin-top:12px}
.pts .h{font-size:12px;color:#7d1414;font-weight:700;margin-bottom:6px}
.pts ul{padding-left:18px;font-size:12.5px;color:#555;line-height:1.9}
.word{display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px dashed #e8e2d8}
.word:last-child{border-bottom:none}
.word .n{font-size:14px;font-weight:700;color:#7d1414;min-width:96px}
.word .d{font-size:12.5px;color:#555}
.doc-overview{font-size:12px;color:#888;margin:-6px 0 14px}
.doc-group{margin-bottom:18px}
.doc-group-hd{display:flex;align-items:center;gap:10px;border-left:4px solid;padding-left:12px;margin-bottom:10px}
.dg-name{font-size:15px;font-weight:700}
.dg-count{font-size:12px;color:#999}
.doc-item{border:1px solid #ebe5db;border-left:3px solid;border-radius:8px;padding:14px 16px;margin-bottom:10px;background:#fff}
.doc-meta{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:8px}
.tag{font-size:10.5px;padding:2px 8px;border-radius:4px;color:#fff;background:#9c1c1c}
.tag.type{background:#eef2f7;color:#2c5d8f}
.tag.date{background:transparent;color:#999;padding-left:0}
.doc-title{font-size:14px;font-weight:700;line-height:1.5;color:#2b2b2b;margin-bottom:5px}
.doc-org{font-size:11.5px;color:#999;margin-bottom:8px}
.doc-org b{color:#9c1c1c}
.doc-points{font-size:11.8px;color:#555;line-height:1.9;background:#faf8f3;border-radius:6px;padding:8px 12px}
.doc-use{font-size:11.5px;color:#7a5c22;margin-top:7px}
.doc-use b{color:#9c1c1c}
.answer-card{margin-top:10px;border:1px dashed #d9b64d;background:#fffdf5;border-radius:8px;padding:10px 12px;font-size:11.5px;color:#5b4a22;line-height:1.85}
.answer-card .ac-h{font-size:11.5px;color:#7d1414;font-weight:700;margin-bottom:5px}
.answer-card b{color:#7a5c22}
.mil-case{border:1px solid #ebe5db;border-left:3px solid #9c1c1c;border-radius:8px;padding:11px 14px;margin-bottom:10px;background:#fff}
.mil-case .mc-scene{font-size:13px;font-weight:700;color:#2b2b2b}
.mil-case .mc-transfer{font-size:11.5px;color:#8e44ad;margin:4px 0}
.mil-case .mc-thesis{font-size:11.8px;color:#555;background:#faf8f3;border-radius:6px;padding:7px 10px}
.mil-case .mc-demo{font-size:11.5px;color:#7a5c22;margin-top:5px}
.mil-case .mc-tags{font-size:10.5px;color:#999;margin-top:5px}
.doc-link{display:inline-block;margin-top:8px;font-size:11.5px;color:#2c5d8f;border:1px solid #c9d6e4;border-radius:5px;padding:3px 10px;text-decoration:none}
.stat-chip{display:inline-block;font-size:11px;padding:3px 10px;border-radius:14px;background:#fbeeec;color:#9c1c1c;margin:0 6px 6px 0;border:1px solid #f0d5d2}
.stat-chip b{font-size:12px}
.stat-chip.purple{background:#f4eefa;color:#8e44ad;border-color:#e3d4f0}
.affair-item{border:1px solid #ebe5db;border-left:3px solid;border-radius:8px;padding:12px 15px;margin-bottom:10px;background:#fff}
.af-meta{display:flex;gap:8px;align-items:center;margin-bottom:6px}
.af-cat{font-size:10.5px;color:#fff;padding:2px 8px;border-radius:4px}
.af-date{font-size:10.5px;color:#999}
.af-title{font-size:13.5px;font-weight:700;line-height:1.5;color:#2b2b2b;margin-bottom:6px}
.af-pts{font-size:11.5px;color:#555;line-height:1.8;background:#faf8f3;border-radius:6px;padding:8px 11px}
.af-use{font-size:11.2px;color:#7a5c22;margin-top:6px}
.af-use b{color:#9c1c1c}
.foot{text-align:center;font-size:11.5px;color:#999;padding:16px 0}
.foot b{color:#9c1c1c}
.save-pdf-bar{text-align:center;margin:0 0 16px}
.save-pdf-btn{display:inline-block;background:#2c5d8f;color:#fff;border:none;border-radius:22px;padding:11px 26px;font-size:13px;font-weight:700;cursor:pointer;box-shadow:0 3px 10px rgba(44,93,143,.25)}
.save-pdf-btn:hover{background:#1f4469}
@media print{
  @page{size:A4;margin:12mm 10mm}
  *{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
  body{background:#fff!important;padding:0!important;font-family:"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif!important}
  .wrap{max-width:100%!important}
  .save-pdf-bar{display:none!important}
  .card,.doc-item,.affair-item,.doc-group,.hd{break-inside:avoid;page-break-inside:avoid}
  .card{box-shadow:none!important}
}
</style>
</head>
<body>
<div class="wrap">
  <div class="hd">
    <div class="kicker">北京军转干部申论考核复习 · ${esc(VERSION)}</div>
    <h1>${REPLAY ? '历史研学存档' : '今日研学推送'}</h1>
    <div class="date">${y}年${m}月${d}日 · ${week} · ${REPLAY ? '截至当日内容快照' : `第 ${d} 天`}</div>
  </div>

  <div class="save-pdf-bar">
    <button class="save-pdf-btn" onclick="window.print()">📄 保存本期为 PDF</button>
  </div>

  <div class="card">
    <h2>${REPLAY ? '历史存档口径说明 · 截至当日' : '官网抓取与更新台账 · 今日实测'}</h2>
    ${fetchCardHtml}
  </div>

  <div class="card" style="border:1.5px solid #e7cfa1">
    <h2>📌 ${REPLAY ? '截至当日' : '今日'}新增内容提示</h2>
    ${dailyNewCardHtml}
  </div>

  <div class="card">
    <h2>今日金句</h2>
    <div class="qmark">“</div>
    <div class="qtext">${esc(q.text)}</div>
    <div class="qsrc">—— ${esc(q.source)}</div>
    <div class="quse"><b>申论应用：</b>${esc(q.use)}</div>
  </div>

  <div class="card">
    <h2>重要讲话 · 习近平主席与张升民副主席</h2>
    <div class="doc-overview">本栏专收领导人<b>本人讲话、署名文章、重要指示与宣讲报告</b>原文；截至 ${todayStamp} 累计收录 ${speechesAll.length} 篇（习近平 ${speechesAll.filter(s => s.speaker === '习近平').length} 篇、张升民 ${speechesAll.filter(s => s.speaker === '张升民').length} 篇），网页端「重要讲话专题」可按主讲人、文体与主题检索全部原文。</div>
    ${speechHtml}
  </div>

  <div class="card">
    <h2>时政要闻 · 会议决议与重大时事</h2>
    <div class="doc-overview">截至 ${todayStamp}，按发布时间取最新 ${affairsTop.length} 条，涵盖中央全会/人大决议、《求是》等权威媒体文章与重大时事，均附原文链接；领导人讲话原文另见上一栏「重要讲话」。</div>
    ${affairsHtml}
  </div>

  <div class="card">
    <h2>主题 · 精神分类速览</h2>
    <div class="doc-overview">截至 ${todayStamp}（公文 ${visibleDocs.length} 份、时政 ${affairsSorted.length} 条），按8类政策主题与7类思想精神横向梳理，一份内容可兼具多个标签。</div>
    <div style="font-size:12px;color:#7d1414;font-weight:700;margin:6px 0 4px">政策主题覆盖</div>
    <div>${themeStatHtml}</div>
    <div style="font-size:12px;color:#8e44ad;font-weight:700;margin:12px 0 4px">思想精神频次</div>
    <div>${spiritStatHtml}</div>
  </div>

  <div class="card">
    <h2>今日新增政策 · 官方原文</h2>
    <div class="doc-overview">${REPLAY ? '截至当日快照：' : '每天一张新报纸：'}本栏展示<b>当日（${todayStamp}）新入库</b>的政策，共 ${allDocs.length} 份；截至当日材料库累计 <b>${visibleDocs.length}</b> 份。往期公文请在网页「站内搜索」或「五位一体材料库」中查阅。</div>
    ${allDocs.length ? docGroupsHtml : '<div class="doc-empty" style="text-align:center;padding:26px 12px;color:#888;font-size:13px;line-height:1.9">📭 今日暂无新入库政策。<br>金句、日课、时政、热点词照常更新；<br>全部历史公文请通过网页「站内搜索」或「材料库」查阅。</div>'}
  </div>

  <div class="card">
    <h2>今日理论日课 · 学习纲要（2023版）</h2>
    <span class="badge">${esc(o.badge)}</span>
    <div class="stitle">${esc(o.title)}</div>
    <div class="sbody">${esc(o.body)}</div>
    <div class="pts"><div class="h">要点速记</div><ul>${o.points.map(p => '<li>' + esc(p) + '</li>').join('')}</ul></div>
  </div>

  <div class="card">
    <h2>今日理论日课 · 学习问答</h2>
    <span class="badge blue">${esc(qa.badge)}</span>
    <div class="stitle">${esc(qa.title)}</div>
    <div class="sbody">${esc(qa.body)}</div>
    <div class="pts"><div class="h">要点速记</div><ul>${qa.points.map(p => '<li>' + esc(p) + '</li>').join('')}</ul></div>
  </div>

  <div class="card">
    <h2>今日热点词</h2>
    ${words.map(w => '<div class="word"><div class="n">' + esc(w.name) + '</div><div class="d">' + esc(w.def) + '</div></div>').join('')}
  </div>

  <div class="card">
    <h2>军旅经历 · 申论转化示例</h2>
    <div class="doc-overview">把部队真实经历转化为阅卷认可的论证语言：场景 → 转化角度 → 可用分论点 → 示范句。共 ${MIL_CASES.length} 例，军转干部差异化备考专用。</div>
    ${MIL_CASES.map(c => `
      <div class="mil-case">
        <div class="mc-scene">军营场景｜${esc(c.scene)}</div>
        <div class="mc-transfer">转化角度｜${esc(c.transfer)}</div>
        <div class="mc-thesis">可用分论点｜${esc(c.thesis)}</div>
        <div class="mc-demo">示范句｜${esc(c.demo)}</div>
        <div class="mc-tags">适用主题：${esc(c.tags)}</div>
      </div>`).join('')}
  </div>

  <div class="card" style="text-align:center;background:linear-gradient(135deg,#9c1c1c,#7d1414);color:#fff;border:none">
    <div style="font-size:15px;font-weight:700;margin-bottom:8px">在线完整版 · 手机电脑均可打开</div>
    <div style="font-size:12px;opacity:.9;line-height:1.7;margin-bottom:14px">重要讲话专题 · 每日新增提示 · 纯公文政策时间轴<br>全部栏目随时查阅 · 每日 12:00 与官网抓取同步更新</div>
    <a href="${SHARE_LINK}" style="display:inline-block;background:#fff;color:#9c1c1c;padding:9px 20px;border-radius:22px;text-decoration:none;font-size:13px;font-weight:700">打开在线复习网页 →</a>
    <div style="font-size:10px;opacity:.8;margin-top:12px;word-break:break-all">${esc(SHARE_LINK)}</div>
  </div>

  <div class="foot">版本 <b>${esc(VERSION)}</b> · 每日 <b>12:00</b> 官网抓取并推送 · 来源：中国政府网/北京市政府/退役军人事务部/新华社 · 日拱一卒 · 功不唐捐</div>
  <div style="text-align:center;margin-top:10px;font-size:11px;color:#999;line-height:1.8">© 2026 宇宇爱高高，本项目需求、方案设计由宇宇爱高高独立完成，WorkBuddy仅作为代码辅助生成工具，本人保留全部著作权。</div>
</div>
</body>
</html>`;

const out = path.join(base, '今日推送_' + y + '-' + String(m).padStart(2,'0') + '-' + String(d).padStart(2,'0') + '.html');
fs.writeFileSync(out, html, 'utf8');
console.log('已生成:', out);
console.log(`${REPLAY ? '当日' : '今日'}新增政策:`, allDocs.length, '份（其余历史公文改由站内搜索查阅）');
console.log('截至当日可见公文:', visibleDocs.length, '份；可见时政:', affairsSorted.length, '条');
grouped.forEach(g => console.log('  ' + g.name + ': ' + g.docs.length + ' 份'));
if (REPLAY) { console.log('历史存档回放完成（不执行归档重建、PDF、同步与线上校验）'); process.exit(0); }

/* ==== 重建推送归档清单：扫描目录内所有 今日推送_YYYY-MM-DD.html ==== */
const PUSH_PREFIX = '今日推送_';
const archives = fs.readdirSync(base)
  .filter(f => /^今日推送_\d{4}-\d{2}-\d{2}\.html$/.test(f))
  .map(f => {
    const ds = f.slice(PUSH_PREFIX.length, -5); // 去前缀与 .html
    const [yy, mm, dd] = ds.split('-').map(Number);
    const wd = ['日','一','二','三','四','五','六'][new Date(yy, mm - 1, dd).getDay()];
    return { date: ds, y: yy, m: mm, d: dd, label: `${yy}年${mm}月${dd}日 星期${wd}`, file: f };
  })
  .sort((a, b) => b.date.localeCompare(a.date)); // 日期倒序，最新在前
const archiveJs = '/* 由 gen_daily.js 自动生成：每日推送归档清单，勿手动编辑 */\n'
  + 'const PUSH_ARCHIVE = ' + JSON.stringify(archives, null, 2) + ';\n';
fs.writeFileSync(path.join(base, 'push_archive.js'), archiveJs, 'utf8');
console.log('归档清单已更新:', archives.length, '份推送');

/* ==== 每日修改日志：仅写入本机私有目录（不发布到线上） ==== */
const dateStr = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
if (!fs.existsSync(PRIVATE_DIR)) fs.mkdirSync(PRIVATE_DIR, { recursive: true });
const STATE_FILE = path.join(PRIVATE_DIR, '修改日志_state.json');
const LOG_FILE = path.join(PRIVATE_DIR, '修改日志.md');
const crypto2 = require('crypto');
const tracked = fs.readdirSync(base).filter(f => /\.(js|html|css|md)$/.test(f) && !f.startsWith('今日推送_') && !f.startsWith('修改日志') && !f.startsWith('预览_'));
const hashes = {};
tracked.forEach(f => { hashes[f] = crypto2.createHash('md5').update(fs.readFileSync(path.join(base, f))).digest('hex'); });
let prev = {};
try { prev = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { prev = null; }
const changes = prev
  ? tracked.filter(f => !prev[f] || prev[f] !== hashes[f]).map(f => `- ${f}（${prev[f] ? '已修改' : '新增'}）`)
  : ['（首次运行，建立基线，无对比记录）'];
const todayPolicies = MATERIALS.filter(mm => mm.date === dateStr).map(mm => `- ${mm.title}`);
const logText = `\n## ${dateStr} 修改内容日志\n\n### 文件变更\n${changes.join('\n') || '- 无文件改动'}\n\n### 当日新增政策\n${todayPolicies.join('\n') || '- 无新增政策'}\n\n### 当日推送\n- 今日推送_${dateStr}.html（当日新增 ${todayPolicies.length} 份；材料库累计 ${MATERIALS.length} 份，历史公文改由站内搜索查阅）\n`;
let logAll = '';
try { logAll = fs.readFileSync(LOG_FILE, 'utf8'); } catch (e) { logAll = '# 修改内容日志\n'; }
if (!logAll.includes('## ' + dateStr)) { fs.writeFileSync(LOG_FILE, logAll + logText, 'utf8'); }
fs.writeFileSync(STATE_FILE, JSON.stringify(hashes, null, 2), 'utf8');
// 生成可网页查看的日志页（含目录内所有日志文件内容）
let logMd = '';
try { logMd = fs.readFileSync(LOG_FILE, 'utf8'); } catch (e) {}
const logHtml = '<!DOCTYPE html>\n<html lang="zh-CN">\n<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>修改内容日志</title><style>body{font-family:"PingFang SC",sans-serif;max-width:760px;margin:30px auto;padding:0 18px;color:#333;line-height:1.8}h1{font-size:22px;color:#9c1c1c}h2{font-size:17px;margin-top:28px;border-bottom:1px solid #eee;padding-bottom:6px}pre{white-space:pre-wrap;font-family:inherit;font-size:14px;color:#555}</style></head>\n<body><h1>修改内容日志</h1><pre>' + logMd.replace(/&/g,'&amp;').replace(/</g,'&lt;') + '</pre></body>\n</html>\n';
fs.writeFileSync(path.join(PRIVATE_DIR, '修改日志.html'), logHtml, 'utf8');
console.log('修改日志已更新:', dateStr);

/* ==== 每日自动重建离线单文件版（放站点目录的上级供下载，永不依赖链接） ==== */
try {
  require('child_process').execSync('node "' + path.join(base, 'build_offline.js') + '"', { stdio: 'ignore' });
  console.log('离线单文件版已重建');
} catch (e) { console.error('离线版重建失败:', e.message); }

/* ==== 同步生成 PDF：把每份推送 HTML 转成 PDF，供网页端「下载PDF」按钮下载 ==== */
/* 已存在的跳过，仅当天新增的会生成；失败不影响主推送。PDF 与 HTML 同目录，网页按钮可直接访问 */
try {
  const { execFileSync } = require('child_process');
  const pdfDir = base;
  const chromePath = ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', process.env.CHROME_PATH].filter(Boolean).find(p => { try { return fs.existsSync(p); } catch (e) { return false; } });
  if (chromePath) {
    for (const a of archives) {
      const pdfName = a.file.replace(/\.html$/, '.pdf');
      const pdfOut = path.join(pdfDir, pdfName);
      if (fs.existsSync(pdfOut) && process.env.FORCE_PDF !== '1') continue; // 已存在跳过；FORCE_PDF=1 时全量重生成
      const html = fs.readFileSync(path.join(base, a.file), 'utf8');
      const tmp = path.join(base, '.__pdf_tmp.html');
      fs.writeFileSync(tmp, html, 'utf8'); // 模板已内置 @media print 样式
      try {
        execFileSync(chromePath, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage', '--no-pdf-header-footer', `--print-to-pdf=${pdfOut}`, 'file://' + tmp], { stdio: 'ignore', timeout: 60000 });
        console.log('PDF 已生成:', pdfName);
      } catch (e) {
        console.log('PDF 生成失败(不影响推送):', pdfName);
        try { fs.unlinkSync(pdfOut); } catch (e2) {}
      } finally {
        try { fs.unlinkSync(tmp); } catch (e2) {}
      }
    }
  } else {
    console.log('未找到 Chrome，跳过 PDF 生成（不影响推送）。');
  }
} catch (e) { console.log('PDF 环节跳过:', e.message); }

/* ==== 每日自动同步到 GitHub Pages（保证与 WorkBuddy 站点内容一致） ==== */
try {
  const { execFileSync } = require('child_process');
  const syncScript = path.join(base, 'sync_github.py');
  if (process.env.SKIP_SYNC === '1') {
    console.log('SKIP_SYNC=1：本次跳过同步（批量回放或手工同步场景）');
  } else if (process.env.GITHUB_ACTIONS) {
    console.log('检测到 GitHub Actions 环境：跳过 Contents API 同步，由工作流 git commit/push 统一发布');
  } else if (fs.existsSync(syncScript)) {
    console.log('正在同步到 GitHub Pages…');
    const out = execFileSync('python3', [syncScript], { encoding: 'utf8', timeout: 600000 });
    console.log(out.trim());
  } else {
    console.log('未找到 sync_github.py，跳过 GitHub 同步');
  }
} catch (e) {
  // 如实报告同步失败，但不影响当日推送与 publish.js
  const detail = (e.stderr || e.stdout || e.message || '').toString().trim();
  console.error('GitHub Pages 同步失败（如实报告）:', detail);
}

/* ==== 每日上线真实性校验：核验线上实际内容，不通过即报错 ==== */
try {
  const { execFileSync } = require('child_process');
  const verifyScript = path.join(base, 'verify_online.js');
  if (process.env.GITHUB_ACTIONS) {
    console.log('GitHub Actions 环境：线上校验由工作流在 git push 后执行');
  } else if (process.env.SKIP_SYNC === '1') {
    console.log('SKIP_SYNC=1：本次跳过线上校验（批量回放或手工同步场景）');
  } else if (fs.existsSync(verifyScript)) {
    console.log('正在核验 GitHub Pages 线上实际内容…');
    const vout = execFileSync('node', [verifyScript], { encoding: 'utf8', timeout: 300000 });
    console.log(vout.trim());
  } else {
    console.error('未找到 verify_online.js，无法完成线上校验');
    process.exitCode = 1;
  }
} catch (e) {
  const detail = (e.stderr || e.stdout || e.message || '').toString().trim();
  console.error('线上内容校验失败（如实报告）:', detail);
  process.exitCode = 1;
}
