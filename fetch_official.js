#!/usr/bin/env node
/* ============================================================
 * 每日官网自动抓取与真实入库（2026-12-29 建立）
 * ------------------------------------------------------------
 * 目标：让「时政要闻速览」「军转特色专题」「北京市情专题」每天
 *       真实从官网增量更新；「新政策」生成经核实的候选池供
 *       update_policy.js 逐条核实入库。
 *
 * 抓取源（全部为官方权威站点，逐条核验原文链接可访问）：
 *   1) 中国政府网·最新政策  https://www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json
 *   2) 中国政府网·要闻      https://www.gov.cn/yaowen/liebiao/YAOWENLIEBIAO.json
 *   3) 北京市政府·政策文件  https://www.beijing.gov.cn/zhengce/zhengcefagui/
 *   4) 北京市政府·要闻动态  https://www.beijing.gov.cn/ywdt/
 *   5) 北京市政府·中央部署  https://www.beijing.gov.cn/ywdt/dzyjs/
 *   6) 退役军人事务部·本部信息 https://www.mva.gov.cn/sy/xx/bnxx/
 *
 * 用法：node fetch_official.js [--dry]
 *   --dry 只输出候选台账，不修改 data.js
 * 由 gen_daily.js 每天自动调用；失败如实报错、不伪造内容。
 * ============================================================ */
const fs = require('fs');
const path = require('path');

const BASE = __dirname;
const DATA_FILE = path.join(BASE, 'data.js');
const LEDGER_FILE = path.join(BASE, '官网抓取台账.json');
const DRY = process.argv.includes('--dry');
let ledger = null;

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const nowBJ = new Date(Date.now() + 8 * 3600 * 1000);
const TODAY = `${nowBJ.getUTCFullYear()}-${String(nowBJ.getUTCMonth() + 1).padStart(2, '0')}-${String(nowBJ.getUTCDate()).padStart(2, '0')}`;
const daysAgo = n => new Date(nowBJ.getTime() - n * 86400000).toISOString().slice(0, 10);

const SOURCES = [
  { id: 'gov_policy', name: '中国政府网·最新政策', url: 'https://www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json', kind: 'policy', org: '中国政府网', level: 1 },
  { id: 'gov_news', name: '中国政府网·要闻', url: 'https://www.gov.cn/yaowen/liebiao/YAOWENLIEBIAO.json', kind: 'news', org: '中国政府网', level: 1 },
  { id: 'bj_policy', name: '北京市政府·政策文件', url: 'https://www.beijing.gov.cn/zhengce/zhengcefagui/', kind: 'policy', org: '北京市人民政府', level: 2 },
  { id: 'bj_news', name: '北京市政府·要闻动态', url: 'https://www.beijing.gov.cn/ywdt/', kind: 'news', org: '北京市人民政府', level: 2 },
  { id: 'bj_leaders', name: '北京市政府·中央部署', url: 'https://www.beijing.gov.cn/ywdt/dzyjs/', kind: 'news', org: '北京市人民政府', level: 2 },
  { id: 'mva_news', name: '退役军人事务部·本部信息', url: 'https://www.mva.gov.cn/sy/xx/bnxx/', kind: 'mil', org: '退役军人事务部', level: 2 },
  { id: 'npc_law', name: '中国人大网·法律文件', url: 'http://www.npc.gov.cn/npc/c2/c12435/c12488/', kind: 'policy', org: '全国人民代表大会常务委员会', level: 1 },
  { id: 'npc_decision', name: '中国人大网·决议决定', url: 'http://www.npc.gov.cn/npc/c2/c12435/c12489/', kind: 'policy', org: '全国人民代表大会常务委员会', level: 1 },
  { id: 'npc_legislation', name: '中国人大网·立法动态', url: 'http://www.npc.gov.cn/npc/c2/c183/c199/', kind: 'news', org: '中国人大网', level: 1 },
  { id: 'npc_draft', name: '中国人大网·法律草案审议', url: 'http://www.npc.gov.cn/npc/c2/c183/c12816/', kind: 'news', org: '中国人大网', level: 1 }
];

const THEME_RULES = [
  ['innov', /科技|创新|新质生产力|人工智能|数字|算力|中关村|实验|研发|专精特新/],
  ['economy', /经济|产业|消费|就业|金融|投资|贸易|企业|营商|财政|税收|外贸/],
  ['people', /民生|就业|教育|医疗|养老|社保|住房|退役军人|安置|优抚|群众|基层|接诉即办/],
  ['reform', /改革|开放|条例|规划|机制|治理|放管服|统一大市场/],
  ['party', /党建|全面从严治党|政治局|中央全会|纪检|八项规定|巡视|二十一大/],
  ['edu', /教育|高校|中小学|教师|科普|科学素质|人才/],
  ['eco', /生态|绿色|低碳|环保|污染|碳达峰|流域|美丽中国/],
  ['safe', /安全|国防|军队|双拥|应急|防汛|抗震|稳定/]
];
const SPIRIT_RULES = [
  ['people', /民生|群众|就业|教育|医疗|养老|退役军人|接诉即办|安置/],
  ['innov', /创新|科技|新质生产力|人工智能|数字|改革|规划/],
  ['system', /体系|制度|机制|规划|条例|治理|统筹/],
  ['problem', /问题|短板|薄弱环节|攻坚|整改|风险/],
  ['rule', /法治|法|条例|监督|规范|全面依法/],
  ['open', /开放|合作|协同|京津冀|共建|国际/],
  ['struggle', /强军|国防|奋斗|攻坚|全面从严治党|反腐败/]
];
function tagsOf(text) {
  return {
    themes: THEME_RULES.filter(([, re]) => re.test(text)).map(([k]) => k),
    spirits: SPIRIT_RULES.filter(([, re]) => re.test(text)).map(([k]) => k)
  };
}

async function fetchText(url, timeout = 25000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9', 'Cache-Control': 'no-cache' },
    signal: AbortSignal.timeout(timeout)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.text();
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&mdash;/g, '—')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
const cleanTitle = s => decodeEntities(s).replace(/^【[^】]+】/, '').replace(/\s+/g, ' ').trim();

function parseJsonList(text, src) {
  const arr = JSON.parse(text);
  if (!Array.isArray(arr)) return [];
  return arr.map(it => ({
    title: cleanTitle(it.TITLE || it.title),
    date: String(it.DOCRELPUBTIME || it.date || '').slice(0, 10),
    url: it.URL || it.url,
    org: src.org,
    level: src.level,
    kind: src.kind,
    sourceId: src.id
  })).filter(x => x.title && x.url && /^https?:\/\//.test(x.url));
}

function parseHtmlList(text, src) {
  const out = [];
  const seen = new Set();
  const re = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(text))) {
    let href, title;
    try { href = new URL(decodeEntities(m[1]), src.url).href; } catch { continue; }
    title = cleanTitle(m[2]);
    if (title.length < 8 || title.length > 140) continue;
    if (!/^https?:\/\//.test(href)) continue;
    if (!/(gov\.cn|news\.cn|people\.com\.cn|xinhuanet\.com)/.test(href)) continue;
    if (seen.has(href)) continue;
    const dm = href.match(/(20\d{2})[-/]?(\d{2})[-/]?(\d{2})/);
    let date = dm ? `${dm[1]}-${dm[2]}-${dm[3]}` : '';
    if (!date) {
      const near = text.slice(m.index, m.index + 400).match(/20\d{2}-\d{2}-\d{2}/);
      if (near) date = near[0];
    }
    if (!/^202\d-\d{2}-\d{2}$/.test(date)) continue;
    seen.add(href);
    out.push({ title, date, url: href, org: src.org, level: src.level, kind: src.kind, sourceId: src.id });
  }
  return out;
}

/* 提取官方原文摘要：优先 meta description，其次正文首段，忠实摘录、不编造 */
async function extractSummary(url) {
  try {
    const html = await fetchText(url, 18000);
    let desc = (html.match(/<meta\s+name=["']description["']\s+content=["']([^"']+)["']/i) ||
                html.match(/<meta\s+content=["']([^"']+)["']\s+name=["']description["']/i) || [])[1];
    if (desc && decodeEntities(desc).length >= 25) {
      return splitPoints(decodeEntities(desc));
    }
    // 正文段落
    const paras = Array.from(html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi))
      .map(x => decodeEntities(x[1]))
      .filter(x => x.length >= 40 && x.length <= 600 && !/版权所有|备案|责任编辑|扫一扫|客户端/.test(x));
    if (paras.length) return splitPoints(paras.slice(0, 2).join(' '));
    const title = (html.match(/<title>([^<]+)<\/title>/i) || [])[1];
    return title ? [decodeEntities(title)] : [];
  } catch { return []; }
}
function splitPoints(text) {
  const t = String(text).replace(/\s+/g, ' ').trim();
  const sentences = t.split(/(?<=[。！？；])/).map(s => s.trim()).filter(s => s.length >= 12);
  if (!sentences.length) return t.length >= 20 ? [t.slice(0, 160)] : [];
  const res = [];
  for (const s of sentences) {
    if (res.join('').length >= 200 || res.length >= 3) break;
    res.push(s.length > 150 ? s.slice(0, 150) + '…' : s);
  }
  return res;
}

function makeId(existing, prefix, n = 2) {
  const used = new Set(existing);
  let max = 0;
  for (const id of used) {
    if (typeof id !== 'string' || !id.startsWith(prefix)) continue;
    const num = Number(id.slice(prefix.length));
    if (Number.isInteger(num) && num > max) max = num;
  }
  return prefix + String(max + 1).padStart(n, '0');
}
function insertBeforeClose(src, decl, addition) {
  const start = src.indexOf('const ' + decl);
  if (start < 0) throw new Error('找不到声明 const ' + decl);
  const closeIdx = src.indexOf(decl.includes('{') ? '\n};' : '\n];', start);
  if (closeIdx < 0) throw new Error('找不到区块结束 ' + decl);
  const prev = src.slice(0, closeIdx).trimEnd();
  return prev + (prev.endsWith(',') ? '\n' : ',\n') + addition + src.slice(closeIdx);
}
function lit(v) { return JSON.stringify(String(v)); }

const NEWS_NOISE = /【视频】|视频|图集|独家|快讯|讣告|任免|人事|唁电|悼念|逝世|运动会|球赛|旅游推介|主席会议|党组|分党组|离退休|老干部|考核|督查|辅导报告|专题辅导|全体会|工作会|推进会|调度会|座谈会|论坛|研讨会|交流会|表彰|颁奖/;
const HIGH_VALUE = /习近平|李强|赵乐际|王沪宁|蔡奇|丁薛祥|李希|中共中央|政治局|全会|国务院|人大|规划|十五五|新质生产力|高质量|就业|民生|教育|科技|生态|绿色|改革|开放|安全|国防|军队|退役军人|双拥|安置|接诉即办|京津冀|首都|医疗|养老|乡村|人工智能|八项规定|全面从严治党|草案|审议|金融法|招标投标法|托育服务法|刑事诉讼法|价格治理|产业工人|备案审查|立法/;
const MIL_KW = /退役军人|移交安置|安置|双拥|拥军|优抚|英烈|国防|强军|军队|服兵役|军转|烈士/;
const BJ_KW = /十五五|接诉即办|京津冀|疏解|非首都功能|科技创新中心|城市更新|七有|五性|首都|数智北京|北京|就业|民生|教育|医疗|养老|绿色低碳|人工智能/;

function catOf(title, sourceId) {
  if (/习近平|总书记/.test(title)) return 'speech';
  if (/政治局|全会|人大常委会|国务院常务|会议|决议|规划纲要|公报/.test(title)) return 'meeting';
  if (/求是|人民日报|新华社述评|新华述评|评论员/.test(title)) return 'media';
  return 'current';
}
function useOf(title, pts, kind) {
  const tg = tagsOf(title + ' ' + pts.join(' '));
  const map = { innov: '新质生产力与科技创新', economy: '高质量发展与经济工作', people: '以人民为中心与民生保障',
    reform: '深化改革与制度完善', party: '党的全面领导与政治建设', edu: '教育强国与人才培养',
    eco: '生态文明建设', safe: '国家安全与国防建设' };
  const label = (tg.themes[0] && map[tg.themes[0]]) || '当前时政与首都发展';
  return `可作为${label}主题的最新权威时政依据，用于背景引述、分论点佐证或开头点题；要点摘自官方原文，引用请以原文为准。`;
}

async function main() {
  let src = fs.readFileSync(DATA_FILE, 'utf8');
  const load = names => {
    const sandbox = {};
    new Function('scope', src.replace(/\bconst /g, 'var ') + '\n' + names.map(n => `scope.${n}=${n};`).join('\n'))(sandbox);
    return sandbox;
  };
  const data = load(['MATERIALS', 'AFFAIRS', 'AFFAIR_TAGS', 'MIL_DATA', 'BJ_DATA']);
  const maxNum = (list, prefix) => list.reduce((m, x) => Math.max(m, Number(String(x.id || '').replace(prefix, '')) || 0), 0);
  const normTitle = t => String(t || '').replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, '').toLowerCase();
  const mainNorm = t => normTitle(String(t || '').split(/[——:：|]/)[0].replace(/^新华述评《|《|》$/g, ''));
  const isDupTitle = (title, set) => {
    const n = normTitle(title);
    const mn = mainNorm(title);
    if (!n) return false;
    if (mn.length >= 10 && set.has(mn)) return true;
    for (const e of set) {
      if (typeof e !== 'string') continue;
      if (n === e) return true;
      if (n.length >= 18 && e.length >= 18 && (n.slice(0, 18) === e.slice(0, 18))) return true;
    }
    return false;
  };
  // 已入库公文按书名号内的文件名称去重（防止"关于印发《XX》的通知"换个标题重复进候选）
  const docCore = t => { const m = String(t || '').match(/《([^》]{4,})》/); return m ? normTitle(m[1]) : ''; };
  const existingDocs = new Set(data.MATERIALS.flatMap(m => [docCore(m.title), normTitle(m.title)]).filter(x => x.length >= 6));
  const isDupDoc = t => {
    const c = docCore(t), n = normTitle(t);
    if (c.length >= 6 && existingDocs.has(c)) return true;
    if (n.length >= 10 && existingDocs.has(n)) return true;
    for (const e of existingDocs) if (e.length >= 12 && n.includes(e)) return true;
    return false;
  };
  const existingAffairs = new Set(data.AFFAIRS.flatMap(a => [normTitle(a.title), mainNorm(a.title)]));
  // 同议题去重：人大立法动态与法律草案审议常对同一部法律连续发稿，按议题+近2日窗口去重
  const TOPIC_RE = /产业工人|价格治理|价格法|金融法|托育服务法|招标投标法|公路法|刑事诉讼法|消防救援人员法|金融许可证|侮辱诽谤教师|证据为根据|国有资产法|社会保险法/g;
  const topicKeys = t => Array.from(new Set(String(t || '').match(TOPIC_RE) || []));
  const topicDates = new Map();
  for (const a of data.AFFAIRS) for (const k of topicKeys(a.title)) {
    if (!topicDates.has(k)) topicDates.set(k, []);
    topicDates.get(k).push(a.date);
  }
  const nearTopicDup = (title, date) => {
    const ts = Date.parse(date);
    return topicKeys(title).some(k => (topicDates.get(k) || []).some(d => Math.abs(Date.parse(d) - ts) <= 2 * 86400000));
  };
  const existingMil = new Set(data.MIL_DATA.map(a => normTitle(a.title)));
  const existingBj = new Set(data.BJ_DATA.map(a => normTitle(a.title)));
  const existingMaterials = new Set(data.MATERIALS.map(m => normTitle(m.title)));

  ledger = { date: TODAY, fetchedAt: new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' '),
    sources: [], added: { affairs: [], mil: [], bj: [] }, policyCandidates: [], detailsFetched: 0, errors: [] };

  const allItems = [];
  for (const s of SOURCES) {
    try {
      const text = await fetchText(s.url);
      const items = s.url.endsWith('.json') ? parseJsonList(text, s) : parseHtmlList(text, s);
      const recent = items.filter(x => x.date >= daysAgo(7));
      ledger.sources.push({ id: s.id, name: s.name, url: s.url, ok: true, total: items.length,
        recent: recent.length, latestDate: items.map(x => x.date).sort().pop() || '' });
      allItems.push(...recent);
      console.log(`抓取 OK ${s.name}: 总 ${items.length}，近7日 ${recent.length}，最新 ${items.map(x => x.date).sort().pop() || '-'}`);
    } catch (e) {
      ledger.sources.push({ id: s.id, name: s.name, url: s.url, ok: false, error: e.message });
      ledger.errors.push(`${s.name}: ${e.message}`);
      console.error(`抓取失败 ${s.name}: ${e.message}`);
    }
  }
  if (ledger.sources.every(s => !s.ok)) {
    fs.writeFileSync(LEDGER_FILE, JSON.stringify(ledger, null, 2), 'utf8');
    throw new Error('全部官方源抓取失败，未对数据做任何改动');
  }

  // 去重并按日期倒序、来源层级优先（中央 > 北京市级 > 区级）
  const PRIORITY = { gov_policy: 1, gov_news: 1, npc_law: 1, npc_decision: 1, npc_legislation: 1, npc_draft: 1,
    bj_leaders: 2, mva_news: 2, bj_policy: 3, bj_news: 4 };
  const DISTRICT = /大兴区|东城区|西城区|朝阳区|海淀区|丰台区|石景山区|通州区|昌平区|顺义区|房山区|门头沟区|平谷区|怀柔区|密云区|延庆区|延庆|经济技术开发区|经开区/;
  const uniq = new Map();
  for (const it of allItems) if (!uniq.has(it.url)) uniq.set(it.url, it);
  const items = Array.from(uniq.values()).sort((a, b) =>
    b.date.localeCompare(a.date) || (PRIORITY[a.sourceId] || 9) - (PRIORITY[b.sourceId] || 9)
  );

  // ---- 1) 政策候选池（供 update_policy.js 核实后入库，过滤区级与事务性通知）----
  // 事务性/办事类通知不进候选（公示、遴选、征集、项目指南、名单类等）
  const POLICY_NOISE = /公示|申报|名录|赛事|运动员|技术等级|指南|遴选|认定|复核|征集|揭榜|招标|采购|名单|制氧机|工伤|年检|备案|考核|评估|验收|检查|调研|督导/;
  const policyCandidates = items.filter(x =>
    x.kind === 'policy' && x.date >= daysAgo(5) &&
    !isDupTitle(x.title, existingMaterials) && !isDupDoc(x.title) &&
    !DISTRICT.test(x.title) && !POLICY_NOISE.test(x.title)
  ).slice(0, 12);
  for (const c of policyCandidates.slice(0, 6)) c.excerpt = await getExcerpt(c.url);
  const srcLabel = c => c.sourceId && c.sourceId.startsWith('npc') ? '中国人大网·原文'
    : (c.level === 1 ? '中国政府网·政策原文' : '北京市政府·政策原文');
  ledger.policyCandidates = policyCandidates.map(c => ({
    title: c.title, date: c.date, org: c.org, level: c.level, url: c.url, sourceId: c.sourceId,
    label: srcLabel(c), excerpt: c.excerpt || ''
  }));

  // ---- 1b) 政策覆盖审计：核对中国政府网「最新政策」全库 2026-06 后是否有漏入库的中央顶层文件 ----
  let auditAll = [];
  try {
    const rawPolicy = await fetchText('https://www.gov.cn/zhengce/zuixin/ZUIXINZHENGCE.json');
    auditAll = parseJsonList(rawPolicy, SOURCES[0]).filter(x => x.date >= '2026-06-01');
  } catch (e) { ledger.errors.push('政策覆盖审计: ' + e.message); }
  const auditMissing = auditAll
    .filter(x => !isDupTitle(x.title, existingMaterials) && !isDupDoc(x.title) && !POLICY_NOISE.test(x.title))
    .sort((a, b) => b.date.localeCompare(a.date));
  ledger.policyAudit = {
    totalSinceJune: auditAll.length,
    covered: auditAll.length - auditMissing.length,
    missing: auditMissing.length,
    items: auditMissing.slice(0, 20).map(x => ({ title: x.title, date: x.date, url: x.url, org: x.org }))
  };

  // ---- 2) 时政要闻自动增量（近3日、官方链接、原文摘要）----
  const newsCands = items.filter(x =>
    x.kind === 'news' && x.date >= daysAgo(3) &&
    !DISTRICT.test(x.title) && !/\/ywdt\/gqrd\//.test(x.url) && /市政协/.test(x.title) === false && !/印发《|关于印发/.test(x.title) &&
    !isDupTitle(x.title, existingAffairs) && !nearTopicDup(x.title, x.date) &&
    !NEWS_NOISE.test(x.title) && HIGH_VALUE.test(x.title)
  );
  // 每天最多取 2 条北京市级动态，优先保证中央要闻与讲话不遗漏
  let bjNewsUsed = 0;
  const usedTopics = new Map();
  const newsSelected = newsCands.filter(x => {
    if (x.sourceId !== 'bj_news') return true;
    if (bjNewsUsed >= 2) return false;
    bjNewsUsed++;
    return true;
  }).filter(x => {
    const ks = topicKeys(x.title);
    if (ks.some(k => usedTopics.has(k))) return false;
    ks.forEach(k => usedTopics.set(k, x.date));
    return true;
  }).slice(0, 12);
  const maxAffairs = data.AFFAIRS.length && data.AFFAIRS.map(a => a.date).sort().pop() < daysAgo(2) ? 8 : 5;
  let affAdd = 0, affId = makeId(data.AFFAIRS.map(a => a.id), 'a');
  const affEntries = [], affTags = [];
  for (const c of newsSelected) {
    if (affAdd >= maxAffairs) break;
    const pts = await getExcerpt(c.url);
    if (!pts.length) continue; // 摘要不可核实则不入库，杜绝编造
    const cat = catOf(c.title, c.sourceId);
    const tg = tagsOf(c.title + pts.join(' '));
    const id = affId;
    affId = nextId(affId);
    const label = c.sourceId.startsWith('npc') ? '中国人大网·原文' : (c.sourceId.startsWith('bj') ? '北京市政府·原文' : '中国政府网·原文');
    const affLevel = c.sourceId.startsWith('npc') ? 1 : 2;
    affEntries.push(`  {\n    id: '${id}', cat: '${cat}', level: ${affLevel}, date: '${c.date}', org: '${c.org}',\n    title: ${lit(c.title)},\n    points: [${pts.map(lit).join(', ')}],\n    use: ${lit(useOf(c.title, pts, 'news'))},\n    link: { url: ${lit(c.url)}, label: '${label}' }\n  }`);
    affTags.push(`  ${id}: { themes:[${tg.themes.map(lit).join(',')}], spirits:[${tg.spirits.map(lit).join(',')}] }`);
    ledger.added.affairs.push({ id, date: c.date, title: c.title, url: c.url, points: pts });
    affAdd++;
  }

  // ---- 3) 军转特色专题自动增量（退役军人事务部，近7日）----
  const milCands = items.filter(x =>
    x.sourceId === 'mva_news' && x.date >= daysAgo(7) && !isDupTitle(x.title, existingMil) &&
    !NEWS_NOISE.test(x.title) && MIL_KW.test(x.title)
  ).slice(0, 4);
  let milAdd = 0;
  const milEntries = [];
  for (const c of milCands) {
    if (milAdd >= 2) break;
    const pts = await getExcerpt(c.url);
    if (!pts.length) continue;
    milEntries.push(`  {\n    id: 'mil${String(maxNum(data.MIL_DATA, 'mil') + milAdd + 1).padStart(2, '0')}', level: '部委动态', tag: '军转要闻', date: '${c.date}',\n    title: ${lit(c.title)},\n    points: [${pts.map(lit).join(', ')}],\n    use: ${lit('可用于退役军人保障、移交安置、双拥与国防动员主题，体现军转工作最新部署；要点摘自官方原文，引用请以原文为准。')},\n    link: { url: ${lit(c.url)}, label: '退役军人事务部·原文' }\n  }`);
    ledger.added.mil.push({ date: c.date, title: c.title, url: c.url });
    milAdd++;
  }

  // ---- 4) 北京市情专题自动增量（近7日，首都治理高频主题）----
  const bjCands = items.filter(x =>
    (x.sourceId === 'bj_policy' || x.sourceId === 'bj_news') && x.date >= daysAgo(7) &&
    !isDupTitle(x.title, existingBj) && !NEWS_NOISE.test(x.title) && BJ_KW.test(x.title) &&
    !DISTRICT.test(x.title) && !/\/ywdt\/gqrd\//.test(x.url) && !/市政协|主席会议/.test(x.title) && !/公示|申报|名录|技术等级|运动员|遴选|认定|复核|制氧机|工伤|项目指南|揭榜|征集|档案|储备|服务机构|需求清单|采购|招标|名单|奖励|清单|考核|年度/.test(x.title)
  ).slice(0, 6);
  let bjAdd = 0;
  const bjEntries = [];
  for (const c of bjCands) {
    if (bjAdd >= 2) break;
    const pts = await getExcerpt(c.url);
    if (!pts.length) continue;
    bjEntries.push(`  {\n    id: 'bj${String(maxNum(data.BJ_DATA, 'bj') + bjAdd + 1).padStart(2, '0')}', level: '首都动态', tag: '北京市情', date: '${c.date}',\n    title: ${lit(c.title)},\n    points: [${pts.map(lit).join(', ')}],\n    use: ${lit('可用于首都"四个中心"建设、超大城市治理、京津冀协同与民生保障等北京特色主题，作为本地最新政策与实践论据；引用请以官方原文为准。')},\n    link: { url: ${lit(c.url)}, label: '北京市政府·原文' }\n  }`);
    ledger.added.bj.push({ date: c.date, title: c.title, url: c.url });
    bjAdd++;
  }

  if (!DRY) {
    if (affEntries.length) {
      src = insertBeforeClose(src, 'AFFAIRS = [', affEntries.join(',\n'));
      src = insertBeforeClose(src, 'AFFAIR_TAGS = {', affTags.join(',\n'));
    }
    if (milEntries.length) src = insertBeforeClose(src, 'MIL_DATA = [', milEntries.join(',\n'));
    if (bjEntries.length) src = insertBeforeClose(src, 'BJ_DATA = [', bjEntries.join(',\n'));
    fs.writeFileSync(DATA_FILE, src, 'utf8');
  }
  const after = load(['MATERIALS', 'AFFAIRS', 'MIL_DATA', 'BJ_DATA']);
  ledger.totals = { MATERIALS: after.MATERIALS.length, AFFAIRS: after.AFFAIRS.length,
    MIL_DATA: after.MIL_DATA.length, BJ_DATA: after.BJ_DATA.length,
    latestAffairDate: after.AFFAIRS.map(a => a.date).sort().pop() };
  const ledgerJson = JSON.stringify(ledger, null, 2);
  fs.writeFileSync(LEDGER_FILE, ledgerJson, 'utf8');
  fs.writeFileSync(path.join(BASE, '官网抓取台账.js'), '/* 由 fetch_official.js 自动生成，供网页读取每日真实抓取结果 */\nconst FETCH_LEDGER = ' + ledgerJson + ';\n', 'utf8');
  console.log(`官网抓取完成：时政 +${affAdd}，军转专题 +${milAdd}，北京市情 +${bjAdd}；政策候选 ${policyCandidates.length} 条；原文摘要抓取 ${ledger.detailsFetched} 页`);
  console.log(`库存：公文 ${ledger.totals.MATERIALS}，时政 ${ledger.totals.AFFAIRS}（最新 ${ledger.totals.latestAffairDate}），军转 ${ledger.totals.MIL_DATA}，北京市情 ${ledger.totals.BJ_DATA}`);
  if (ledger.errors.length) console.warn('部分源失败（如实报告）：' + ledger.errors.join('；'));
}

function nextId(id) {
  const m = id.match(/^(.*?)(\d+)$/);
  return m ? m[1] + String(Number(m[2]) + 1).padStart(m[2].length, '0') : id;
}
async function getExcerpt(url) {
  ledger.detailsFetched++;
  return await extractSummary(url);
}

main().catch(e => { console.error('官网抓取失败（如实报告）:', e.stack || e.message); process.exitCode = 1; });
