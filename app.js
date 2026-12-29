/* ============ 交互逻辑 ============ */

const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));

const LEVEL_NAME = { 1: '中央级', 2: '北京市级', 3: '省级', 4: '参考' };
const LEVEL_SHORT = { 1: '中央级（中共中央/国务院/部委）', 2: '省级（北京市）', 3: '省级政府', 4: '权威媒体话题' };

const state = {
  domain: 'all',
  level: 'all',
  type: 'all',
  keyword: '',
  prioritySort: true,
  quoteIndex: 0,
  favQuotes: new Set(),
  studyTab: 'outline',
  selectedDay: new Date().getDate(),
  wordCat: '全部',
  affairsCat: 'all',
  affairsRange: 'all',
  dateFilter: 'all',
  hideRoutine: true,
  pushMode: 'day',
  themeSel: null,
  spiritSel: null,
  tlOrg: 'all',
  tlDomain: 'all',
  tlMonth: 'all',
  tlType: 'all',
  tlKeyword: '',
  speechSpeaker: 'all',
  speechKind: 'all',
  speechTheme: 'all',
  speechKeyword: '',
  dailyNewOpen: false
};
/* 事务性/征求意见类通知：申论备考价值低，默认可一键隐藏并在排序中降权 */
const ROUTINE_RE = /征求意见|公开征集|名单|公示|揭榜|技术等级|运动员|需求清单|任免|贺电|致慰问电/;
const isRoutineDoc = m => ROUTINE_RE.test(m.title || '');

/* 合并原热点词与扩充关键词（按名称去重，扩充词补入） */
const ALL_WORDS = (() => {
  const map = new Map();
  HOTWORDS.forEach(w => map.set(w.name, { ...w, weight: w.weight || 6 }));
  EXTRA_KEYWORDS.forEach(w => { if (!map.has(w.name)) map.set(w.name, w); });
  return Array.from(map.values());
})();

/* ---------- 日期 ---------- */
function dateInfo() {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth() + 1;
  const d = now.getDate();
  const week = ['日','一','二','三','四','五','六'][now.getDay()];
  return { now, y, m, d, week, full: `${y}年${m}月${d}日 星期${week}` };
}

/* ---------- 视图切换 ---------- */
function switchView(view, record = true) {
  // 校验视图合法性，已关闭栏目与非法视图统一回退到今日概览
  if (view === 'skills' || view === 'express' || !document.getElementById('view-' + view)) view = 'home';
  $$('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
  // 返回上层面包屑：导航中心页隐藏，其余显示当前栏目名
  const crumb = $('#crumbBar');
  if (crumb) {
    crumb.classList.toggle('show', view !== 'nav');
    const cur = $('#crumbCurrent');
    if (cur) cur.textContent = VIEW_NAME[view] || '当前栏目';
  }
  // 让移动端顶栏标题显示当前栏目
  const mt = $('#mtTitle');
  if (mt) mt.textContent = VIEW_NAME[view] || '军转申论研学';
  // 关闭移动端菜单
  $('#sidebar').classList.remove('open');
  $('#overlay').classList.remove('show');
  document.body.classList.remove('nav-open');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  // 把当前栏目写入地址栏，便于从原文链接返回或刷新后仍停留在本栏目
  if (record && typeof history !== 'undefined' && history.pushState) {
    const hash = '#/' + view;
    if (location.hash !== hash) {
      history.pushState({ view }, '', hash);
    }
  }
}

/* ---------- 从地址栏恢复视图（支持刷新/返回/外链回来） ---------- */
function viewFromHash() {
  const raw = (location.hash || '').replace(/^#\/?/, '');
  if (raw === 'skills' || raw === 'express') return 'home';
  return document.getElementById('view-' + raw) ? raw : 'home';
}
function initHashNav() {
  // 首次进入：按地址栏 hash 定位栏目
  switchView(viewFromHash(), false);
  // 浏览器前进/后退
  window.addEventListener('popstate', () => switchView(viewFromHash(), false));
}

function initNav() {
  $$('.nav-item').forEach(item => {
    item.addEventListener('click', () => switchView(item.dataset.view));
  });
  // 返回上层面包屑按钮
  const crumbBack = $('#crumbBack');
  if (crumbBack) crumbBack.addEventListener('click', () => switchView('nav'));
  // 事件委托：支持动态渲染的跳转入口
  document.addEventListener('click', e => {
    const target = e.target.closest && e.target.closest('[data-goto]');
    if (target) switchView(target.dataset.goto);
  });
  // 移动端菜单：打开抽屉并锁定背景滚动
  const openNav = () => {
    $('#sidebar').classList.add('open');
    $('#overlay').classList.add('show');
    document.body.classList.add('nav-open');
  };
  const closeNav = () => {
    $('#sidebar').classList.remove('open');
    $('#overlay').classList.remove('show');
    document.body.classList.remove('nav-open');
  };
  $('#menuBtn').addEventListener('click', openNav);
  $('#overlay').addEventListener('click', closeNav);
  const navClose = $('#navClose');
  if (navClose) navClose.addEventListener('click', closeNav);
  // Esc 关闭抽屉
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('#sidebar').classList.contains('open')) closeNav();
  });
  // 横竖屏切换时若回到宽屏，复位抽屉状态
  window.addEventListener('resize', () => {
    if (window.innerWidth > 1024 && $('#sidebar').classList.contains('open')) closeNav();
  });
}

/* ---------- 首页 ---------- */
function initHome() {
  const di = dateInfo();
  $('#sideDate').textContent = di.full;
  $('#homeDateChip').textContent = di.full;
  $('#homeGreeting').textContent = '欢迎回来，今天是' + di.m + '月' + di.d + '日，坚持学习，离目标更近一步。';

  $('#statMaterial').textContent = MATERIALS.length;
  $('#statQuote').textContent = QUOTES.length;
  $('#statWord').textContent = ALL_WORDS.length;
  $('#statDay').textContent = di.d;

  // 今日金句（按日期偏移）
  const idx = (di.d - 1) % QUOTES.length;
  renderQuote(idx, '#homeQuoteText', '#homeQuoteSource', '#homeQuoteUse');
  $('#homeQuoteRefresh').addEventListener('click', () => {
    state.quoteIndex = (state.quoteIndex + 1) % QUOTES.length;
    renderQuote(state.quoteIndex, '#homeQuoteText', '#homeQuoteSource', '#homeQuoteUse');
  });
  state.quoteIndex = idx;

  // 今日日课
  const oi = (di.d - 1) % OUTLINE_DAYS.length;
  const qi = (di.d - 1) % QA_DAYS.length;
  $('#homeOutlineTitle').textContent = OUTLINE_DAYS[oi].title;
  $('#homeOutlineDesc').textContent = OUTLINE_DAYS[oi].badge + ' · ' + OUTLINE_DAYS[oi].points[0];
  $('#homeQATitle').textContent = QA_DAYS[qi].title;
  $('#homeQADesc').textContent = QA_DAYS[qi].badge + ' · ' + QA_DAYS[qi].points[0];

  renderFiveOverview();
  renderPulse();
  renderHomeSpecialDuo();
  renderHomeQuickPush();
}

/* ---------- 每日官网抓取态势（真实台账，非估算） ---------- */
function pulseHtml() {
  const L = (typeof FETCH_LEDGER !== 'undefined') ? FETCH_LEDGER : null;
  if (!L) return '<div style="font-size:13px;color:#888">暂无官网抓取台账，请检查每日抓取脚本是否执行。</div>';
  const ok = (L.sources || []).filter(s => s.ok).length;
  const failed = (L.sources || []).filter(s => !s.ok);
  const add = L.added || { affairs: [], mil: [], bj: [] };
  const today = L.date || '';
  const todayAff = AFFAIRS.filter(a => a.date === today).length;
  const todayMil = (typeof MIL_DATA !== 'undefined' ? MIL_DATA : []).filter(x => x.date === today).length;
  const todayBj = (typeof BJ_DATA !== 'undefined' ? BJ_DATA : []).filter(x => x.date === today).length;
  const latestAffair = AFFAIRS.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
  const rows = (L.sources || []).map(s =>
    `<span class="pulse-src ${s.ok ? 'ok' : 'bad'}">${s.name}<b>${s.ok ? '近7日 ' + s.recent + ' 条' : '抓取失败：' + (s.error || '未知原因')}</b></span>`).join('');
  return `
    <div class="pulse-hd">
      <div><span class="pulse-dot"></span><b>每日官网抓取与更新态势</b><span class="pulse-time">${L.fetchedAt || L.date}（北京时间）</span></div>
      <span class="pulse-badge" style="${failed.length ? 'background:#fbeeec;color:#9c1c1c;border-color:#f0d5d2' : ''}">${ok}/${(L.sources || []).length} 官方源实测成功${failed.length ? ' · ' + failed.length + ' 源失败' : ''}</span>
    </div>
    ${failed.length ? `<div class="notice-bar" style="margin-bottom:12px;border-left-color:#9c1c1c"><span>⚠ 本次有 <b>${failed.length}</b> 个官方源抓取失败：${failed.map(s => s.name).join('、')}。对应栏目可能未更新，请核对下方失败原因。</span></div>` : ''}
    <div class="pulse-metrics">
      <div class="pm"><span class="pm-n">${todayAff}</span><span class="pm-l">今日时政（发布日）</span></div>
      <div class="pm"><span class="pm-n">${(L.policyCandidates || []).length}</span><span class="pm-l">政策待核实</span></div>
      <div class="pm"><span class="pm-n">${todayMil}</span><span class="pm-l">今日军转动态</span></div>
      <div class="pm"><span class="pm-n">${todayBj}</span><span class="pm-l">今日北京动态</span></div>
      <div class="pm"><span class="pm-n">${AFFAIRS.length}</span><span class="pm-l">时政库总量</span></div>
      <div class="pm"><span class="pm-n">${MATERIALS.length}</span><span class="pm-l">公文库总量</span></div>
    </div>
    <div class="pulse-srcs">${rows}</div>
    ${latestAffair ? `<div class="pulse-note">最新时政：<b>${latestAffair.date} ${latestAffair.title}</b> · 每日 12:00 自动抓取中国政府网、中国人大网、北京市政府、退役军人事务部原文并核验上线。</div>` : ''}`;
}
function renderPulse() {
  const html = pulseHtml();
  ['#navPulse', '#homePulse'].forEach(sel => { const el = $(sel); if (el) el.innerHTML = html; });
}

/* ---------- 今日新增醒目提示（基于真实入库台账，非估算） ---------- */
function dailyNewInfo() {
  const L = (typeof FETCH_LEDGER !== 'undefined') ? FETCH_LEDGER : null;
  if (L && L.dailyNew && Array.isArray(L.dailyNew.groups) && L.dailyNew.groups.length) return L.dailyNew;
  // 兜底：从台账 added 字段构造，保证离线打开也不空白
  const add = (L && L.added) || {};
  const map = [
    ['affairs', '时政要闻', add.affairs || []],
    ['mil', '军转特色', add.mil || []],
    ['bj', '北京市情', add.bj || []],
    ['speeches', '重要讲话', add.speeches || []]
  ];
  const groups = map.filter(([, , arr]) => arr.length).map(([view, name, arr]) => ({
    view, name, items: arr.map(x => ({ title: x.title, date: x.date, url: x.url }))
  }));
  return { date: (L && L.date) || '', total: groups.reduce((n, g) => n + g.items.length, 0), groups };
}
function renderDailyNew() {
  const dn = dailyNewInfo();
  const groups = dn.groups || [];
  state.dailyNewGroups = new Set(groups.map(g => g.view).filter(Boolean));
  const summary = groups.map(g => `${g.name} ${g.items.length}`).join(' · ');
  const total = typeof dn.total === 'number' ? dn.total : groups.reduce((n, g) => n + g.items.length, 0);
  const html = `
    <div class="daily-new ${state.dailyNewOpen ? 'open' : ''}">
      <div class="dn-hd">
        <div class="dn-left">
          <span class="dn-pill">今日更新</span>
          <b>${dn.date || '今日'} 新增 ${total} 条</b>
          <span class="dn-sum">${summary || '详见下方抓取态势'}</span>
        </div>
        <button class="dn-toggle" type="button">${state.dailyNewOpen ? '收起清单 ▴' : '查看今日新增清单 ▾'}</button>
      </div>
      ${state.dailyNewOpen ? `<div class="dn-body">
        ${dn.note ? `<div class="dn-tip" style="color:var(--red-deep)"><b>栏目更新：</b>${dn.note}</div>` : ''}
        <div class="dn-tip">以下为 <b>${dn.date}</b> 实际入库条目，已同步至 <a href="https://yylgg.github.io/shenlun/" target="_blank" rel="noopener">https://yylgg.github.io/shenlun/</a>，点击标题可直接核验官方原文。</div>
        ${groups.map(g => `<div class="dn-group">
          <div class="dn-gh"><span>${g.name}</span><b>${g.items.length} 条</b><a class="text-btn" data-goto="${g.view}">进入栏目 →</a></div>
          <ul>${g.items.map(it => `<li><span class="dn-date">${it.date || dn.date}</span>${it.added && it.added !== it.date ? '<span class="dn-backfill">补录</span>' : ''}${it.url ? `<a href="${it.url}" target="_blank" rel="noopener">${it.title} ↗</a>` : `<span>${it.title}</span>`}</li>`).join('')}</ul>
        </div>`).join('') || '<div class="dn-tip">今日暂无新增条目，以官网抓取态势为准。</div>'}
      </div>` : ''}
    </div>`;
  ['#navDailyNew', '#homeDailyNew'].forEach(sel => { const el = $(sel); if (el) el.innerHTML = html; });
  // 侧栏与导航卡片 NEW 红点角标
  $$('.nav-item').forEach(item => {
    const v = item.dataset.view;
    const badge = item.querySelector('.nav-new');
    if (state.dailyNewGroups.has(v)) {
      if (!badge) item.insertAdjacentHTML('beforeend', '<span class="nav-new">NEW</span>');
    } else if (badge) badge.remove();
  });
  $$('.nav-card').forEach(card => {
    const v = card.dataset.newFor;
    const badge = card.querySelector('.nc-new');
    if (state.dailyNewGroups.has(v)) {
      if (!badge) {
        const n = card.querySelector('.nc-name');
        if (n) n.insertAdjacentHTML('beforeend', '<span class="nc-new">今日更新</span>');
      }
    } else if (badge) badge.remove();
  });
  $$('.dn-toggle').forEach(btn => btn.addEventListener('click', () => {
    state.dailyNewOpen = !state.dailyNewOpen;
    renderDailyNew();
  }));
}

function renderHomeSpecialDuo() {
  const el = $('#homeSpecialDuo');
  if (!el) return;
  const mil = (MIL_DATA || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 2);
  const bj = (BJ_DATA || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 2);
  const card = (x, kind, view) => `
    <div class="duo-card ${kind}" data-goto="${view}">
      <div class="duo-meta"><span>${x.tag}</span><span>${x.date}</span></div>
      <div class="duo-title">${x.title}</div>
      <div class="duo-use">${x.link && x.link.label ? x.link.label + ' · ' : ''}点击查看专题全文 →</div>
    </div>`;
  el.innerHTML = `<div class="duo-col"><div class="duo-hd">军转特色专题 <a class="text-btn" data-goto="mil">全部 ${MIL_DATA.length} 条 →</a></div>${mil.map(x => card(x, 'mil', 'mil')).join('')}</div>` +
    `<div class="duo-col"><div class="duo-hd">北京市情专题 <a class="text-btn" data-goto="bj">全部 ${BJ_DATA.length} 条 →</a></div>${bj.map(x => card(x, 'bj', 'bj')).join('')}</div>`;
}

function renderHomeQuickPush() {
  const el = $('#homeQuickPush');
  if (!el || typeof PUSH_ARCHIVE === 'undefined') return;
  el.innerHTML = PUSH_ARCHIVE.slice(0, 7).map(p => `
    <a class="qp-item" href="${encodeURIComponent(p.file)}" target="_blank" rel="noopener">
      <span class="qp-date">${p.m}月${p.d}日</span><span class="qp-label">${p.label}</span><span class="qp-arrow">阅读 →</span>
    </a>`).join('');
}

function renderQuote(idx, textSel, srcSel, useSel) {
  const q = QUOTES[idx];
  $(textSel).textContent = q.text;
  $(srcSel).textContent = '—— ' + q.source;
  $(useSel).textContent = '申论应用：' + q.use;
}

function renderFiveOverview() {
  const container = $('#fiveOverview');
  container.innerHTML = '';
  DOMAINS.filter(d => d.key !== 'all').forEach(d => {
    const count = MATERIALS.filter(m => m.domain === d.key).length;
    const card = document.createElement('div');
    card.className = 'five-card';
    card.innerHTML = `
      <div class="five-icon" style="background:${d.color}">${d.icon}</div>
      <div class="five-name">${d.name}</div>
      <div class="five-count">${count} 份材料</div>`;
    card.addEventListener('click', () => {
      state.domain = d.key;
      switchView('library');
      renderDomainTabs();
      renderMaterials();
    });
    container.appendChild(card);
  });
}

/* ---------- 重要讲话专题 ---------- */
function initSpeeches() {
  const list = typeof LEADER_SPEECHES !== 'undefined' ? LEADER_SPEECHES : [];
  const dc = $('#speechDateChip');
  if (dc) dc.textContent = '收录 ' + list.length + ' 篇 · 截至 ' + (list.map(s => s.date).sort().pop() || '');
  const thSel = $('#speechTheme');
  if (thSel) Array.from(new Set(list.map(s => s.theme).filter(Boolean))).sort().forEach(t => {
    const opt = document.createElement('option');
    opt.value = t; opt.textContent = t;
    thSel.appendChild(opt);
  });
  const bind = (sel, key, ev) => { const el = $(sel); if (el) el.addEventListener(ev, e => { state[key] = e.target.value; renderSpeeches(); }); };
  bind('#speechSpeaker', 'speechSpeaker', 'change');
  bind('#speechKind', 'speechKind', 'change');
  bind('#speechTheme', 'speechTheme', 'change');
  bind('#speechKeyword', 'speechKeyword', 'input');
  const reset = $('#speechReset');
  if (reset) reset.addEventListener('click', () => {
    state.speechSpeaker = 'all'; state.speechKind = 'all'; state.speechTheme = 'all'; state.speechKeyword = '';
    $('#speechSpeaker').value = 'all'; $('#speechKind').value = 'all'; $('#speechTheme').value = 'all'; $('#speechKeyword').value = '';
    renderSpeeches();
  });
  renderSpeeches();
}
function renderSpeeches() {
  const list = (typeof LEADER_SPEECHES !== 'undefined' ? LEADER_SPEECHES : [])
    .slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const top = $('#speechTop');
  if (top) {
    const xi = list.find(s => s.speaker === '习近平');
    const zs = list.find(s => s.speaker === '张升民');
    const card = s => s ? `<div class="sp-top-card" data-speaker="${s.speaker}">
      <div class="sp-top-hd"><span class="sp-avatar ${s.speaker === '张升民' ? 'zs' : 'xi'}">${s.speaker.slice(0, 1)}</span>
      <div><b>${s.speaker}${s.speaker === '张升民' ? '副主席' : '主席'}</b><span>${s.date} · ${s.kind}</span></div>
      <span class="sp-top-new">最新</span></div>
      <div class="sp-top-title">${s.title}</div>
      <a class="text-btn" href="${s.link.url}" target="_blank" rel="noopener">阅读官方原文 →</a>
    </div>` : '';
    top.innerHTML = card(xi) + card(zs);
    top.querySelectorAll('.sp-top-card').forEach(c => c.addEventListener('click', e => {
      if (e.target.closest('a')) return;
      state.speechSpeaker = c.dataset.speaker;
      $('#speechSpeaker').value = state.speechSpeaker;
      renderSpeeches();
    }));
  }
  const kw = state.speechKeyword.trim().toLowerCase();
  const knownKinds = new Set(['重要讲话', '署名文章', '重要指示', '宣讲报告', '致辞', '贺信']);
  let filtered = list.filter(s => {
    if (state.speechSpeaker !== 'all' && s.speaker !== state.speechSpeaker) return false;
    if (state.speechKind !== 'all') {
      if (state.speechKind === '其他' ? knownKinds.has(s.kind) : s.kind !== state.speechKind) return false;
    }
    if (state.speechTheme !== 'all' && s.theme !== state.speechTheme) return false;
    if (kw && !(s.title + ' ' + s.speaker + ' ' + s.theme + ' ' + s.points.join('')).toLowerCase().includes(kw)) return false;
    return true;
  });
  const meta = $('#speechMeta');
  if (meta) meta.textContent = `共 ${filtered.length} 篇 · 习近平 ${filtered.filter(s => s.speaker === '习近平').length} 篇 · 张升民 ${filtered.filter(s => s.speaker === '张升民').length} 篇`;
  const box = $('#speechList');
  if (!box) return;
  if (!filtered.length) { box.innerHTML = '<div class="notice-bar">当前筛选条件下暂无讲话，请重置筛选。</div>'; return; }
  box.innerHTML = filtered.map(s => `<div class="speech-card">
    <div class="sp-meta">
      <span class="sp-avatar ${s.speaker === '张升民' ? 'zs' : 'xi'}">${s.speaker.slice(0, 1)}</span>
      <span class="sp-speaker">${s.speaker}<small>${s.role}</small></span>
      <span class="sp-kind">${s.kind}</span>
      <span class="sp-theme">${s.theme}</span>
      <span class="mc-date">${s.date}</span>
    </div>
    <div class="mc-title">${s.title}</div>
    <div class="mc-org">来源：<b>${s.org}</b></div>
    <div class="mc-points"><div class="mc-points-head">核心要点（摘自官方原文）</div><ul>${s.points.map(p => `<li>${p}</li>`).join('')}</ul></div>
    <div class="mc-use"><b>申论应用：</b>${s.use}</div>
    <a class="mc-link" href="${s.link.url}" target="_blank" rel="noopener">${s.link.label} ↗</a>
  </div>`).join('');
}

/* ---------- 时政要闻 ---------- */
const AFFAIRS_CAT_NAME = { speech: '最新讲话', meeting: '会议决议', media: '权威媒体', current: '时事热点' };
const AFFAIRS_LEVEL_NAME = { 1: '最高层', 2: '中央媒体' };

function initAffairs() {
  const container = $('#affairsFilter');
  container.innerHTML = '';
  AFFAIRS_CATS.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'filter-btn' + (state.affairsCat === c.key ? ' active' : '');
    btn.textContent = c.name;
    btn.style.setProperty('--fc', c.color);
    btn.addEventListener('click', () => { state.affairsCat = c.key; initAffairs(); });
    container.appendChild(btn);
  });
  $$('#affairsRange .filter-btn').forEach(btn => {
    btn.onclick = () => {
      state.affairsRange = btn.dataset.range;
      $$('#affairsRange .filter-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderAffairs();
    };
  });
  renderAffairs();
  renderHomeAffairs();
}

function renderAffairs() {
  let list = AFFAIRS.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  if (state.affairsCat !== 'all') list = list.filter(a => a.cat === state.affairsCat);
  if (state.affairsRange !== 'all') {
    const cutoff = new Date(Date.now() - Number(state.affairsRange) * 86400000).toISOString().slice(0, 10);
    list = list.filter(a => a.date >= cutoff);
  }
  $('#affairsMeta').textContent = `共 ${list.length} 条${state.affairsCat === 'all' ? '' : ' · ' + AFFAIRS_CAT_NAME[state.affairsCat]}` +
    (state.affairsRange === 'all' ? '' : ` · 近 ${state.affairsRange} 日`);
  const container = $('#affairsList');
  container.innerHTML = '';
  list.forEach(a => {
    const cat = AFFAIRS_CATS.find(c => c.key === a.cat);
    const card = document.createElement('div');
    card.className = 'affairs-card cat-' + a.cat;
    card.innerHTML = `
      <div class="mc-top">
        <span class="ac-badge cat-${a.cat}">${AFFAIRS_CAT_NAME[a.cat]}</span>
        <span class="ac-level">${AFFAIRS_LEVEL_NAME[a.level] || '权威来源'}</span>
        <span class="mc-date">${a.date}</span>
      </div>
      <div class="mc-title">${a.title}</div>
      <div class="mc-org">来源：<b>${a.org}</b></div>
      <div class="mc-points">
        <div class="mc-points-head">要点速记</div>
        <ul>${a.points.map(p => `<li>${p}</li>`).join('')}</ul>
      </div>
      <div class="mc-use"><b>申论应用：</b>${a.use}</div>
      <a class="mc-link" href="${a.link.url}" target="_blank" rel="noopener">${a.link.label} ↗</a>`;
    container.appendChild(card);
  });
}

function renderHomeAffairs() {
  const container = $('#homeAffairs');
  if (!container) return;
  container.innerHTML = '';
  const list = AFFAIRS.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 5);
  list.forEach(a => {
    const el = document.createElement('div');
    el.className = 'am-item';
    el.innerHTML = `
      <span class="am-tag cat-${a.cat}">${AFFAIRS_CAT_NAME[a.cat]}</span>
      <span class="am-title">${a.title}</span>
      <span class="am-date">${a.date}</span>`;
    el.addEventListener('click', () => switchView('affairs'));
    container.appendChild(el);
  });
}

/* ---------- 材料库 ---------- */
function initLibrary() {
  // 领域标签
  renderDomainTabs();
  // 筛选
  $('#levelFilter').addEventListener('change', e => { state.level = e.target.value; renderMaterials(); });
  $('#typeFilter').addEventListener('change', e => { state.type = e.target.value; renderMaterials(); });
  $('#dateFilter').addEventListener('change', e => { state.dateFilter = e.target.value; renderMaterials(); });
  $('#searchInput').addEventListener('input', e => { state.keyword = e.target.value.trim(); renderMaterials(); });
  $('#prioritySort').addEventListener('change', e => { state.prioritySort = e.target.checked; renderMaterials(); });
  const hideRoutine = $('#hideRoutine');
  if (hideRoutine) {
    hideRoutine.checked = state.hideRoutine;
    hideRoutine.addEventListener('change', e => { state.hideRoutine = e.target.checked; renderMaterials(); });
  }
  $('#resetFilter').addEventListener('click', () => {
    state.domain = 'all'; state.level = 'all'; state.type = 'all'; state.dateFilter = 'all';
    state.keyword = ''; state.prioritySort = true; state.hideRoutine = true;
    $('#levelFilter').value = 'all'; $('#typeFilter').value = 'all'; $('#dateFilter').value = 'all';
    $('#searchInput').value = ''; $('#prioritySort').checked = true;
    if (hideRoutine) hideRoutine.checked = true;
    renderDomainTabs(); renderMaterials();
  });
  renderMaterials();
}

function renderDomainTabs() {
  const container = $('#domainTabs');
  container.innerHTML = '';
  DOMAINS.forEach(d => {
    const btn = document.createElement('button');
    btn.className = 'domain-tab' + (state.domain === d.key ? ' active' : '');
    btn.textContent = (d.key === 'all' ? '全部领域' : d.name) +
      (d.key === 'all' ? '' : ' (' + MATERIALS.filter(m => m.domain === d.key).length + ')');
    btn.addEventListener('click', () => { state.domain = d.key; renderDomainTabs(); renderMaterials(); });
    container.appendChild(btn);
  });
}

function renderMaterials() {
  const routineTotal = MATERIALS.filter(isRoutineDoc).length;
  let list = MATERIALS.filter(m => {
    if (state.hideRoutine && isRoutineDoc(m)) return false;
    if (state.domain !== 'all' && m.domain !== state.domain) return false;
    if (state.level !== 'all' && String(m.level) !== state.level) return false;
    if (state.type !== 'all' && m.type !== state.type) return false;
    if (state.keyword) {
      const text = (m.title + m.org + m.points.join('') + m.use).toLowerCase();
      if (!text.includes(state.keyword.toLowerCase())) return false;
    }
    return true;
  });

  if (state.prioritySort) {
    list.sort((a, b) => (isRoutineDoc(a) - isRoutineDoc(b)) || a.level - b.level || String(b.date || '').localeCompare(String(a.date || '')));
  } else {
    list.sort((a, b) => (isRoutineDoc(a) - isRoutineDoc(b)) || String(b.date || '').localeCompare(String(a.date || '')));
  }

  if (state.dateFilter !== 'all') {
    const cutoff = new Date(Date.now() - Number(state.dateFilter) * 86400000).toISOString().slice(0, 10);
    list = list.filter(m => m.date >= cutoff);
  }

  $('#resultMeta').textContent = `显示 ${list.length} / ${MATERIALS.length} 份材料 · 含答题语言转化卡 ${list.filter(m => m.card).length} 份` +
    (state.hideRoutine ? ` · 已隐藏 ${routineTotal} 份事务性/征求意见通知` : '') +
    (state.prioritySort ? ' · 已按来源优先级排序（上级在先）' : ' · 按发布时间排序');

  const container = $('#materialList');
  container.innerHTML = '';
  if (list.length === 0) {
    container.innerHTML = '<div style="padding:40px;text-align:center;color:#888">没有符合条件的材料，请调整筛选条件。</div>';
    return;
  }

  list.forEach(m => {
    const dom = DOMAINS.find(d => d.key === m.domain);
    const card = document.createElement('div');
    card.className = `material-card lv${m.level}`;
    card.innerHTML = `
      <div class="mc-top">
        <span class="mc-badge lv${m.level}">${LEVEL_NAME[m.level]}</span>
        <span class="mc-domain">${dom.name}</span>
        <span class="mc-type">${m.type}</span>
        <span class="mc-date">${m.date}</span>
      </div>
      <div class="mc-title">${m.title}</div>
      <div class="mc-org">发文机关：<b>${m.org}</b></div>
      <div class="mc-points">
        <div class="mc-points-head">核心要点</div>
        <ul>${m.points.map(p => `<li>${p}</li>`).join('')}</ul>
      </div>
      <div class="mc-use"><b>申论应用：</b>${m.use}</div>
      ${m.card ? `<div class="answer-card" style="margin-top:8px;border:1px dashed #d9b64d;background:#fffdf5;border-radius:8px;padding:10px 12px;font-size:12px;color:#5b4a22;line-height:1.8"><div style="font-weight:700;color:#7d1414;margin-bottom:4px">答题语言转化卡</div><div><b>${m.card.lead}</b></div><div>${m.card.points.map(p => '· ' + p).join('<br>')}</div><div>${m.card.ending}</div><div>${m.card.useFor}</div></div>` : ''}
      <div class="mc-actions">
        <a class="mc-link" href="${m.link.url}" target="_blank" rel="noopener">${m.link.label} ↗</a>
        <button class="mc-read-btn${(progress.read || []).includes(m.id) ? ' done' : ''}" data-id="${m.id}">${(progress.read || []).includes(m.id) ? '✓ 已读' : '○ 标记已读'}</button>
      </div>`;
    const rb = $('.mc-read-btn', card);
    rb.addEventListener('click', () => { toggleProgress('read', m.id); renderMaterials(); });
    container.appendChild(card);
  });
}

/* ---------- 热点词 ---------- */
function initHotwords() {
  const cats = ['全部', ...new Set(ALL_WORDS.map(w => w.cat))];
  const totalEl = $('#wordTotalCount');
  if (totalEl) totalEl.textContent = ALL_WORDS.length;
  const container = $('#wordFilter');
  cats.forEach(c => {
    const btn = document.createElement('button');
    btn.className = 'domain-tab' + (state.wordCat === c ? ' active' : '');
    btn.textContent = c;
    btn.addEventListener('click', () => {
      state.wordCat = c;
      $$('#wordFilter .domain-tab').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderWords();
    });
    container.appendChild(btn);
  });
  renderWords();
}

function renderWords() {
  const list = ALL_WORDS.filter(w => state.wordCat === '全部' || w.cat === state.wordCat);
  const container = $('#wordGrid');
  container.innerHTML = '';
  list.forEach(w => {
    const card = document.createElement('div');
    card.className = 'word-card';
    card.innerHTML = `
      <div class="word-name">${w.name}<span class="word-cat">${w.cat}</span></div>
      <div class="word-def">${w.def}</div>
      <div class="word-use"><b>应用角度：</b>${w.use}</div>`;
    container.appendChild(card);
  });
}

/* ---------- 每日金句 ---------- */
function initQuotes() {
  const di = dateInfo();
  state.quoteIndex = (di.d - 1) % QUOTES.length;
  // 从本地进度恢复收藏
  if (progress.fav && progress.fav.length) {
    state.favQuotes = new Set(progress.fav.map(i => Number(i)).filter(i => i >= 0 && i < QUOTES.length));
  }
  renderBigQuote();
  renderQuoteLibrary();

  $('#quoteRefresh').addEventListener('click', () => {
    state.quoteIndex = (state.quoteIndex + 1) % QUOTES.length;
    renderBigQuote();
  });
  $('#favQuote').addEventListener('click', () => {
    if (state.favQuotes.has(state.quoteIndex)) {
      state.favQuotes.delete(state.quoteIndex);
      $('#favQuote').textContent = '☆ 收藏本句';
    } else {
      state.favQuotes.add(state.quoteIndex);
      $('#favQuote').textContent = '★ 已收藏';
    }
    progress.fav = Array.from(state.favQuotes);
    saveProgress(progress);
    renderQuoteLibrary();
  });
}

function renderBigQuote() {
  const q = QUOTES[state.quoteIndex];
  $('#bigQuoteText').textContent = q.text;
  $('#bigQuoteSource').textContent = '—— ' + q.source;
  $('#bigQuoteUse').textContent = '申论应用：' + q.use;
  $('#favQuote').textContent = state.favQuotes.has(state.quoteIndex) ? '★ 已收藏' : '☆ 收藏本句';
}

function renderQuoteLibrary() {
  const container = $('#quoteLibrary');
  container.innerHTML = '';
  QUOTES.forEach((q, i) => {
    const item = document.createElement('div');
    item.className = 'ql-item' + (state.favQuotes.has(i) ? ' fav' : '');
    item.innerHTML = `
      ${state.favQuotes.has(i) ? '<span class="ql-star">★</span>' : ''}
      <div>${q.text}</div>
      <div class="ql-src">—— ${q.source}</div>`;
    item.addEventListener('click', () => { state.quoteIndex = i; renderBigQuote(); });
    container.appendChild(item);
  });
  $('#favCount').textContent = `共 ${QUOTES.length} 条 · 已收藏 ${state.favQuotes.size} 条`;
}

/* ---------- 理论学习日课 ---------- */
function initStudy() {
  const di = dateInfo();
  state.selectedDay = di.d;

  $$('#studySwitch .sw-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.studyTab = btn.dataset.tab;
      $$('#studySwitch .sw-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      renderStudy();
    });
  });

  $('#prevDay').addEventListener('click', () => {
    const days = daysInMonth(di.y, di.m);
    state.selectedDay = state.selectedDay > 1 ? state.selectedDay - 1 : days;
    renderStudy();
  });
  $('#nextDay').addEventListener('click', () => {
    const days = daysInMonth(di.y, di.m);
    state.selectedDay = state.selectedDay < days ? state.selectedDay + 1 : 1;
    renderStudy();
  });

  renderStudy();
  renderStudyMap();
}

function daysInMonth(y, m) { return new Date(y, m, 0).getDate(); }

function renderStudy() {
  const di = dateInfo();
  const days = daysInMonth(di.y, di.m);
  const dataArr = state.studyTab === 'outline' ? OUTLINE_DAYS : QA_DAYS;
  const idx = (state.selectedDay - 1) % dataArr.length;
  const item = dataArr[idx];

  $('#studyDayNum').textContent = state.selectedDay;
  $('#studyBadge').textContent = item.badge;
  $('#studyTitle').textContent = item.title;
  $('#studyBody').textContent = item.body;
  $('#studyPoints').innerHTML = `
    <div class="study-points-head">要点速记</div>
    <ul>${item.points.map(p => `<li>${p}</li>`).join('')}</ul>`;

  renderStudyLinkBox(item, idx);

  // 标记已学（按 tab + 课程序号存唯一 id）
  const doneKey = (state.studyTab === 'outline' ? 'o-' : 'q-') + idx;
  const doneBtn = $('#studyDoneBtn');
  if (doneBtn) {
    const isDone = (progress.studied || []).includes(doneKey);
    doneBtn.textContent = isDone ? '● 本课已学（点击取消）' : '○ 标记本课已学';
    doneBtn.classList.toggle('done', isDone);
    doneBtn.onclick = () => {
      toggleProgress('studied', doneKey);
      renderStudy();
    };
  }

  renderCalendar(di, days);
}

/* 理论学习 → 申论主题转化提示 */
const THEME_KW = {
  innov: /创新|科技|新质生产力|人工智能|数字|自立自强/,
  economy: /经济|高质量|发展|产业|就业|市场|分配/,
  people: /人民|群众|民生|共同富裕|获得感|急难愁盼/,
  reform: /改革|开放|制度|治理|效能/,
  party: /党|政治|全面从严治党|领导|初心|使命/,
  edu: /教育|人才|文化|科学|素质/,
  eco: /生态|绿色|美丽|低碳|环境/,
  safe: /安全|国防|风险|稳定|底线/
};
function renderStudyLinkBox(item, idx) {
  const box = $('#studyLinkBox');
  if (!box) return;
  const text = item.badge + item.title + item.body + item.points.join(' ');
  const matched = THEMES.filter(t => (THEME_KW[t.key] || /.^/.test('')).test(text));
  const useThemes = matched.length ? matched : THEMES.slice(0, 2);
  const relatedDocs = MATERIALS.filter(m => {
    const tags = (MATERIAL_TAGS && MATERIAL_TAGS[m.id]) || { themes: [] };
    return useThemes.some(t => tags.themes.includes(t.key));
  }).length;
  box.innerHTML = `
    <div class="slb-h">理论学习 → 申论作答转化</div>
    <div class="slb-chips">${useThemes.map(t => `<span style="border-color:${t.color};color:${t.color}">${t.name}</span>`).join('')}</div>
    <div class="slb-tip">可引用角度：以本课「${(item.points[0] || item.title).slice(0, 42)}${(item.points[0] || item.title).length > 42 ? '…' : ''}」作为理论依据，搭配材料库中 ${relatedDocs} 份同主题公文与「时政要闻速览」最新条目，构成<b>理论定性 + 政策依据 + 现实案例</b>的论证链。</div>`;
}

/* 理论学习体系总览：章节地图、主题对照、三步学习法 */
function renderStudyMap() {
  const el = $('#studyMap');
  if (!el) return;
  const studied = new Set(progress.studied || []);
  const doneOutline = OUTLINE_DAYS.filter((_, i) => studied.has('o-' + i)).length;
  const doneQa = QA_DAYS.filter((_, i) => studied.has('q-' + i)).length;
  const chapters = [...new Set(OUTLINE_DAYS.map(x => x.badge))];
  const qaParts = [...new Set(QA_DAYS.map(x => x.badge))];
  const themeRows = THEMES.map(t => {
    const n = MATERIALS.filter(m => ((MATERIAL_TAGS && MATERIAL_TAGS[m.id]) || {}).themes?.includes(t.key)).length;
    const sample = OUTLINE_DAYS.find(o => (THEME_KW[t.key] || /.^/.test('')).test(o.badge + o.title + o.body + o.points.join('')));
    return `<tr><td><span class="map-dot" style="background:${t.color}"></span><b>${t.name}</b></td><td>${n} 份公文</td><td>${sample ? sample.badge + ' · ' + sample.title : '结合时政与热点词积累'}</td></tr>`;
  }).join('');
  el.innerHTML = `
    <div class="panel-head"><h3>理论学习体系与申论应用对照</h3></div>
    <div class="map-metrics">
      <div><b>${OUTLINE_DAYS.length}</b><span>纲要日课（已学 ${doneOutline}）</span></div>
      <div><b>${QA_DAYS.length}</b><span>学习问答（已学 ${doneQa}）</span></div>
      <div><b>${chapters.length}</b><span>纲要章节覆盖</span></div>
      <div><b>${QUOTES.length}</b><span>配套金句储备</span></div>
    </div>
    <div class="map-cols">
      <div><div class="map-h">《学习纲要（2023年版）》章节地图</div><div class="map-tags">${chapters.map(c => `<span>${c}</span>`).join('')}</div></div>
      <div><div class="map-h">《学习问答》专题地图</div><div class="map-tags">${qaParts.map(c => `<span>${c}</span>`).join('')}</div></div>
    </div>
    <div class="map-h" style="margin-top:14px">理论主题 ⇄ 公文与日课对照</div>
    <table class="map-table"><thead><tr><th>申论主题</th><th>材料支撑</th><th>对应理论日课（示例）</th></tr></thead><tbody>${themeRows}</tbody></table>
    <div class="map-method"><b>三步内化法：</b>① 读本课要点，划出理论定性词；② 对照上表调取同主题公文与最新时政；③ 转化为「理论依据 → 政策落点 → 首都/军转实践」的作答句。</div>`;
}

function renderCalendar(di, days) {
  $('#calTitle').textContent = `${di.y}年${di.m}月 · 学习日历`;
  const firstWeek = new Date(di.y, di.m - 1, 1).getDay();
  const container = $('#calendar');
  container.innerHTML = '';
  ['日','一','二','三','四','五','六'].forEach(w => {
    const el = document.createElement('div');
    el.className = 'cal-week'; el.textContent = w;
    container.appendChild(el);
  });
  for (let i = 0; i < firstWeek; i++) {
    const el = document.createElement('div');
    el.className = 'cal-cell empty';
    container.appendChild(el);
  }
  for (let d = 1; d <= days; d++) {
    const el = document.createElement('div');
    let cls = 'cal-cell ';
    if (d === di.d) cls += 'today ';
    else if (d < di.d) cls += 'done ';
    else cls += 'future ';
    if (d === state.selectedDay) cls += 'selected';
    el.className = cls;
    el.textContent = d;
    el.addEventListener('click', () => { state.selectedDay = d; renderStudy(); });
    container.appendChild(el);
  }
}

/* ---------- 主题·精神分类 ---------- */
function initTopics() {
  // 主题卡片
  const tg = $('#themeGrid');
  tg.innerHTML = '';
  THEMES.forEach(t => {
    const docCount = MATERIALS.filter(m => (MATERIAL_TAGS[m.id]?.themes || []).includes(t.key)).length;
    const affCount = AFFAIRS.filter(a => (AFFAIR_TAGS[a.id]?.themes || []).includes(t.key)).length;
    const total = docCount + affCount;
    const max = 12;
    const card = document.createElement('div');
    card.className = 'theme-card' + (state.themeSel === t.key ? ' selected' : '');
    card.innerHTML = `
      <div class="tc-icon" style="background:${t.color}">${t.icon}</div>
      <div class="tc-name">${t.name}</div>
      <div class="tc-count">材料 ${docCount} 份 · 时政 ${affCount} 条</div>
      <div class="tc-bar"><i style="width:${Math.min(100, total / max * 100)}%;background:${t.color}"></i></div>`;
    card.addEventListener('click', () => {
      state.themeSel = state.themeSel === t.key ? null : t.key;
      state.spiritSel = null;
      renderTopicSelection();
    });
    tg.appendChild(card);
  });

  // 精神卡片
  const sg = $('#spiritGrid');
  sg.innerHTML = '';
  SPIRITS.forEach(s => {
    const docCount = MATERIALS.filter(m => (MATERIAL_TAGS[m.id]?.spirits || []).includes(s.key)).length;
    const affCount = AFFAIRS.filter(a => (AFFAIR_TAGS[a.id]?.spirits || []).includes(s.key)).length;
    const card = document.createElement('div');
    card.className = 'spirit-card' + (state.spiritSel === s.key ? ' selected' : '');
    card.style.borderLeftColor = s.color;
    card.innerHTML = `
      <div class="sp-card-name">${s.name}</div>
      <div class="sp-card-desc">${s.desc}</div>
      <div class="sp-card-count">关联材料 ${docCount} 份 · 时政 ${affCount} 条</div>`;
    card.addEventListener('click', () => {
      state.spiritSel = state.spiritSel === s.key ? null : s.key;
      state.themeSel = null;
      renderTopicSelection();
    });
    sg.appendChild(card);
  });

  $('#topicDetailClose').addEventListener('click', () => {
    state.themeSel = null; state.spiritSel = null; renderTopicSelection();
  });
}

function renderTopicSelection() {
  $$('#themeGrid .theme-card').forEach((el, i) => el.classList.toggle('selected', THEMES[i].key === state.themeSel));
  $$('#spiritGrid .spirit-card').forEach((el, i) => el.classList.toggle('selected', SPIRITS[i].key === state.spiritSel));
  const panel = $('#topicDetailPanel');
  const key = state.themeSel || state.spiritSel;
  if (!key) { panel.style.display = 'none'; return; }
  panel.style.display = 'block';
  const isTheme = !!state.themeSel;
  const obj = isTheme ? THEMES.find(t => t.key === key) : SPIRITS.find(s => s.key === key);
  $('#topicDetailTitle').textContent = `${obj.name} · 关联内容`;
  const field = isTheme ? 'themes' : 'spirits';
  const docs = MATERIALS.filter(m => (MATERIAL_TAGS[m.id]?.[field] || []).includes(key));
  const affs = AFFAIRS.filter(a => (AFFAIR_TAGS[a.id]?.[field] || []).includes(key)).sort((a,b)=>String(b.date || '').localeCompare(String(a.date || '')));
  let html = '';
  affs.forEach(a => {
    html += `<div class="td-item"><span class="td-kind">时政·${AFFAIRS_CAT_NAME_T[catOfA(a)] || ''}</span><span class="td-title">${a.title}</span><span class="td-date">${a.date}</span><a href="${a.link.url}" target="_blank" rel="noopener">原文↗</a></div>`;
  });
  docs.forEach(m => {
    const dom = DOMAINS.find(d => d.key === m.domain);
    html += `<div class="td-item"><span class="td-kind doc">${dom ? dom.name : '材料'}</span><span class="td-title">${m.title}</span><span class="td-date">${m.date}</span><a href="${m.link.url}" target="_blank" rel="noopener">原文↗</a></div>`;
  });
  $('#topicDetailList').innerHTML = html || '<p class="muted">暂无关联内容</p>';
}
function catOfA(a) { return a.cat; }
const AFFAIRS_CAT_NAME_T = { speech: '讲话', meeting: '决议', media: '媒体', current: '时事' };

/* ---------- 数据统计看板 ---------- */
function barChart(el, data, max) {
  el.innerHTML = data.map(d => `
    <div class="bar-row">
      <div class="bar-label" title="${d.name}">${d.name}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${max ? (d.value / max * 100) : 0}%;background:${d.color}"><span>${d.value}</span></div></div>
      <div class="bar-num">${d.suffix || ''}</div>
    </div>`).join('');
}

function donutChart(el, data) {
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const r = 54, c = 2 * Math.PI * r;
  let offset = 0;
  const circles = data.map(d => {
    const len = d.value / total * c;
    const seg = `<circle cx="75" cy="75" r="${r}" fill="none" stroke="${d.color}" stroke-width="18"
      stroke-dasharray="${len} ${c - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 75 75)"></circle>`;
    offset += len;
    return seg;
  }).join('');
  const legend = data.map(d => `
    <div class="dl-row"><span class="dl-dot" style="background:${d.color}"></span><span class="dl-name">${d.name}</span><span class="dl-val">${d.value} (${Math.round(d.value/total*100)}%)</span></div>`).join('');
  el.innerHTML = `<div class="donut-wrap"><svg class="donut" viewBox="0 0 150 150">
    <circle cx="75" cy="75" r="${r}" fill="none" stroke="#eee" stroke-width="18"></circle>
    ${circles}
    <text x="75" y="70" text-anchor="middle" font-size="20" font-weight="700" fill="#7d1414">${total}</text>
    <text x="75" y="88" text-anchor="middle" font-size="10" fill="#888">条目</text>
  </svg><div class="donut-legend">${legend}</div></div>`;
}

function initStats() {
  // 概览数字
  const lvCount = { 1: MATERIALS.filter(m=>m.level===1).length, 2: MATERIALS.filter(m=>m.level===2).length, 3: MATERIALS.filter(m=>m.level===3).length };
  const cards = [
    { num: MATERIALS.length + AFFAIRS.length, lbl: '总条目' },
    { num: MATERIALS.length, lbl: '政策公文' },
    { num: AFFAIRS.length, lbl: '时政要闻' },
    { num: THEMES.length, lbl: '政策主题' },
    { num: ALL_WORDS.length, lbl: '关键词' },
    { num: SPIRITS.length, lbl: '思想精神' }
  ];
  $('#statCards').innerHTML = cards.map(c => `<div class="stat-box"><div class="num">${c.num}</div><div class="lbl">${c.lbl}</div></div>`).join('');

  // 五位一体分布
  const domData = DOMAINS.filter(d=>d.key!=='all').map(d => ({
    name: d.name, value: MATERIALS.filter(m=>m.domain===d.key).length, color: d.color
  }));
  barChart($('#chartDomain'), domData, Math.max(...domData.map(d=>d.value)));

  // 来源层级
  const levelData = [
    { name: '中共中央/国务院', value: lvCount[1], color: '#9c1c1c' },
    { name: '中央部委', value: lvCount[2], color: '#2c5d8f' },
    { name: '省级政府', value: lvCount[3], color: '#3a7d55' }
  ].filter(d=>d.value>0);
  donutChart($('#chartLevel'), levelData);

  // 主题覆盖
  const themeData = THEMES.map(t => ({
    name: t.name,
    value: MATERIALS.filter(m=>(MATERIAL_TAGS[m.id]?.themes||[]).includes(t.key)).length +
           AFFAIRS.filter(a=>(AFFAIR_TAGS[a.id]?.themes||[]).includes(t.key)).length,
    color: t.color
  })).sort((a,b)=>b.value-a.value);
  barChart($('#chartTheme'), themeData, Math.max(...themeData.map(d=>d.value)));

  // 精神频次
  const spiritData = SPIRITS.map(s => ({
    name: s.name,
    value: MATERIALS.filter(m=>(MATERIAL_TAGS[m.id]?.spirits||[]).includes(s.key)).length +
           AFFAIRS.filter(a=>(AFFAIR_TAGS[a.id]?.spirits||[]).includes(s.key)).length,
    color: s.color
  })).sort((a,b)=>b.value-a.value);
  barChart($('#chartSpirit'), spiritData, Math.max(...spiritData.map(d=>d.value)));

  // 时政分类占比
  const affData = AFFAIRS_CATS.filter(c=>c.key!=='all').map(c => ({
    name: c.name, value: AFFAIRS.filter(a=>a.cat===c.key).length, color: c.color
  }));
  donutChart($('#chartAffair'), affData);

  // 文种结构
  const typeMap = {};
  MATERIALS.forEach(m => typeMap[m.type] = (typeMap[m.type]||0)+1);
  const typeData = Object.entries(typeMap).map(([name,value],i) => ({
    name, value, color: ['#9c1c1c','#2c5d8f','#3a7d55','#d68910','#8e44ad','#c0392b','#5d6d7e','#b8912f'][i%8]
  })).sort((a,b)=>b.value-a.value);
  barChart($('#chartType'), typeData, Math.max(...typeData.map(d=>d.value)));

  // 词云
  const catColor = { '经济':'#c0392b','理论':'#9c1c1c','社会':'#2c5d8f','政治':'#8e44ad','生态':'#3a7d55','安全':'#5d6d7e','文化':'#d68910' };
  const cloud = ALL_WORDS.slice().sort((a,b)=>b.weight-a.weight);
  $('#wordCloud').innerHTML = cloud.map(w => {
    const size = 12 + w.weight * 2.2;
    return `<span class="wc-word" style="font-size:${size}px;color:${catColor[w.cat]||'#7d1414'}" title="${w.def.slice(0,60)}…">${w.name}</span>`;
  }).join('');

  // 排行 TOP15
  const ranked = ALL_WORDS.slice().sort((a,b)=>b.weight-a.weight).slice(0,15);
  $('#wordRank').innerHTML = ranked.map((w,i) => `
    <div class="wr-row"><span class="wr-rank">${i+1}</span><span class="wr-name">${w.name}</span><span class="wr-cat">${w.cat}</span><span class="wr-w">${w.weight}</span></div>`).join('');
}

/* ---------- 导航中心 ---------- */
const NAV_GROUPS = [
  { el: '#navGroup1', items: [
    { view: 'home', name: '今日概览', icon: '◎', color: '#9c1c1c', count: '', desc: '每日金句、当日理论日课与五位一体入口，快速进入学习状态。' },
    { view: 'push', name: '每日推送存档', icon: '▦', color: '#c0392b', count: (typeof PUSH_ARCHIVE !== 'undefined' ? PUSH_ARCHIVE.length : 0) + ' 份', desc: '每天12:00的复习卡片按日期倒序存档，随时回看任意一天的完整推送。' },
    { view: 'progress', name: '学习进度打卡', icon: '◐', color: '#16a085', count: '', desc: '自动记录已学日课、已读材料与收藏金句，本机保存，形成复习闭环。' }
  ]},
  { el: '#navGroup2', items: [
    { view: 'speeches', name: '重要讲话专题', icon: '★', color: '#9c1c1c', count: (typeof LEADER_SPEECHES !== 'undefined' ? LEADER_SPEECHES.length : 0) + ' 篇', desc: '习近平主席重要讲话、重要文章与重要指示，张升民副主席等军委领导讲话与署名文章，集中收录、单独成栏。' },
    { view: 'affairs', name: '时政要闻速览', icon: '◉', color: '#c0392b', count: AFFAIRS.length + ' 条', desc: '中央政治局与全国人大常委会决议、新华社权威述评及近期重大时事，按日滚动更新（领导人讲话另见「重要讲话专题」）。' },
    { view: 'library', name: '五位一体材料库', icon: '▤', color: '#2c5d8f', count: MATERIALS.length + ' 份', desc: '经济/政治/文化/社会/生态五类公文，支持层级、文种筛选与搜索。' },
    { view: 'topics', name: '主题·精神分类', icon: '◈', color: '#8e44ad', count: THEMES.length + '主题·' + SPIRITS.length + '精神', desc: '按政策主题与思想精神两条主线横向梳理，点击卡片看关联内容。' },
    { view: 'stats', name: '数据统计看板', icon: '▧', color: '#d68910', count: '6 图表', desc: '领域/层级/主题/精神/时政/文种分布图，关键词词云与热度排行。' },
    { view: 'timeline', name: '政策时间轴', icon: '⌁', color: '#2980b9', count: MATERIALS.length + ' 份公文', desc: '仅收录正式公文文种，按发布时间倒序、分月呈现政策演进脉络；不含新闻、讲话与解读。' },
    { view: 'hotwords', name: '申论热点词', icon: '✦', color: '#c0392b', count: ALL_WORDS.length + ' 词', desc: '高频考点词的内涵释义与作答应用角度，助力规范表达。' },
    { view: 'quotes', name: '每日金句', icon: '❝', color: '#b8912f', count: QUOTES.length + ' 条', desc: '按日轮换的经典论述，可收藏，用于开头结尾与论证。' }
  ]},
  { el: '#navGroup4', items: [
    { view: 'mil', name: '军转特色专题', icon: '✦', color: '#9c1c1c', count: MIL_DATA.length + ' 条', desc: '退役军人保障、强军思想、双拥与国防，普通公考资料中没有的加分点。' },
    { view: 'bj', name: '北京市情专题', icon: '▣', color: '#2c5d8f', count: BJ_DATA.length + ' 条', desc: '四个中心、十五五规划、接诉即办、七有五性、京津冀协同与首都最新动态。' }
  ]},
  { el: '#navGroup3', items: [
    { view: 'study', name: '纲要·问答日课', icon: '◷', color: '#3a7d55', count: (OUTLINE_DAYS.length + QA_DAYS.length) + ' 课', desc: '《学习纲要2023版》与《学习问答》原著＋2026时政拓展，31天一轮不重复。' },
    { view: 'about', name: '使用说明', icon: 'ⓘ', color: '#5d6d7e', count: '', desc: '资料定位、来源与优先级规则、军转申论重点掌握清单。' }
  ]}
];

const VIEW_NAME = {
  home: '今日概览', nav: '导航中心', push: '每日推送存档', speeches: '重要讲话', affairs: '时政要闻', library: '材料库',
  topics: '主题分类', stats: '统计看板', timeline: '政策时间轴', hotwords: '热点词',
  quotes: '金句', mil: '军转特色', bj: '北京市情',
  progress: '学习进度', study: '理论日课', about: '使用说明'
};

function initNavCenter() {
  const vl = $('#versionLabel');
  if (vl && typeof VERSION !== 'undefined') vl.textContent = VERSION;
  const di = dateInfo();
  const chip = $('#navDateChip');
  if (chip) chip.textContent = di.full;

  NAV_GROUPS.forEach(g => {
    const container = $(g.el);
    if (!container) return;
    container.innerHTML = '';
    g.items.forEach(it => {
      const card = document.createElement('div');
      card.className = 'nav-card';
      card.dataset.newFor = it.view;
      const isNew = state.dailyNewGroups && state.dailyNewGroups.has(it.view);
      card.innerHTML = `
        <div class="nc-icon" style="background:${it.color}">${it.icon}</div>
        <div class="nc-body">
          <div class="nc-name">${it.name}${it.count ? `<span class="nc-count">${it.count}</span>` : ''}${isNew ? '<span class="nc-new">今日更新</span>' : ''}</div>
          <div class="nc-desc">${it.desc}</div>
        </div>
        <span class="nc-arrow">→</span>`;
      card.addEventListener('click', () => switchView(it.view));
      container.appendChild(card);
    });
  });

  // 全站搜索
  const input = $('#globalSearch');
  const results = $('#globalSearchResults');
  const clearBtn = $('#nsClear');
  const buildIndex = () => {
    const idx = [];
    NAV_GROUPS.forEach(g => g.items.forEach(it => idx.push({ kind: 'view', label: '栏目', name: it.name, view: it.view, kw: it.name + it.desc })));
    ALL_WORDS.forEach(w => idx.push({ kind: 'word', label: '热点词', name: w.name, view: 'hotwords', kw: w.name + w.def, def: w.def }));
    MATERIALS.forEach(m => idx.push({ kind: 'material', label: '公文', name: m.title, view: 'library', domain: m.domain, kw: m.title + m.org + m.points.join('') }));
    if (typeof LEADER_SPEECHES !== 'undefined') LEADER_SPEECHES.forEach(s => idx.push({ kind: 'speech', label: '讲话', name: s.title, view: 'speeches', kw: s.title + s.speaker + s.theme + ' ' + s.points.join('') }));
    AFFAIRS.forEach(a => idx.push({ kind: 'affair', label: '时政', name: a.title, view: 'affairs', kw: a.title + a.points.join('') }));
    QUOTES.forEach(q => idx.push({ kind: 'quote', label: '金句', name: q.text.slice(0, 40), view: 'quotes', kw: q.text + q.source }));
    return idx;
  };
  const index = buildIndex();
  const escHtml = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const highlight = (text, kw) => {
    const t = escHtml(text);
    if (!kw) return t;
    const safe = escHtml(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return t.replace(new RegExp(safe, 'gi'), m => `<mark>${m}</mark>`);
  };
  const kindClass = { view: 'k-view', word: 'k-word', material: 'k-material', speech: 'k-speech', affair: 'k-affair', quote: 'k-view' };

  // 搜索模式：site=站内（搜本网页已发布内容），web=全网（跳转到搜索引擎）
  let searchMode = 'site';
  const modeBox = $('#nsMode');
  const webTip = $('#nsWebTip');
  if (modeBox) {
    modeBox.querySelectorAll('button').forEach(btn => {
      btn.addEventListener('click', () => {
        modeBox.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        searchMode = btn.dataset.mode;
        input.placeholder = searchMode === 'site'
          ? '搜索本网页已发布的内容：栏目、热点词、政策文件、时政要闻…（如：十五五、新质生产力、就业、双拥）'
          : '输入关键词，按回车全网搜索（如：2026年北京市军转安置政策）';
        if (webTip) webTip.classList.toggle('show', searchMode === 'web');
        results.classList.remove('show'); results.innerHTML = '';
        if (kwVal()) doSearch();
      });
    });
  }
  const kwVal = () => input.value.trim();

  const doSearch = () => {
    const kw = input.value.trim();
    clearBtn.classList.toggle('show', !!kw);
    if (!kw) { results.classList.remove('show'); results.innerHTML = ''; return; }
    if (searchMode === 'web') { results.classList.remove('show'); return; }
    const lower = kw.toLowerCase();
    let matches = index.filter(it => it.kw.toLowerCase().includes(lower));
    // 栏目优先，其余按相关度（名称命中靠前）
    matches.sort((a, b) => {
      const an = a.name.toLowerCase().includes(lower) ? 0 : 1;
      const bn = b.name.toLowerCase().includes(lower) ? 0 : 1;
      return an - bn;
    });
    matches = matches.slice(0, 30);
    if (!matches.length) {
      results.innerHTML = '<div class="nsr-empty">未找到相关内容，换个关键词试试</div>';
    } else {
      results.innerHTML = matches.map((it, i) => `
        <div class="nsr-item" data-i="${i}">
          <span class="nsr-kind ${kindClass[it.kind]}">${it.label}</span>
          <span class="nsr-title">${highlight(it.name, kw)}</span>
          <span class="nsr-hint">${VIEW_NAME[it.view] || ''} →</span>
        </div>`).join('');
      results.querySelectorAll('.nsr-item').forEach(el => {
        el.addEventListener('click', () => {
          const it = matches[Number(el.dataset.i)];
          if (it.domain) { state.domain = it.domain; }
          switchView(it.view);
          if (it.view === 'library') { renderDomainTabs(); renderMaterials(); }
          input.value = ''; results.classList.remove('show'); clearBtn.classList.remove('show');
        });
      });
    }
    results.classList.add('show');
  };
  input.addEventListener('input', doSearch);
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { input.value = ''; doSearch(); input.blur(); }
    if (e.key === 'Enter') {
      const kw = input.value.trim();
      if (!kw) return;
      if (searchMode === 'web') {
        window.open('https://www.bing.com/search?q=' + encodeURIComponent(kw), '_blank', 'noopener');
      } else if (results.classList.contains('show') && results.querySelector('.nsr-item')) {
        results.querySelector('.nsr-item').click();
      }
    }
  });
  clearBtn.addEventListener('click', () => { input.value = ''; doSearch(); input.focus(); });
  renderPulse();
}

/* ---------- 每日推送存档 ---------- */
function initPush() {
  const list = $('#pushArchiveList');
  const meta = $('#pushMeta');
  if (!list) return;
  const archive = (typeof PUSH_ARCHIVE !== 'undefined' && Array.isArray(PUSH_ARCHIVE)) ? PUSH_ARCHIVE : [];
  const modeBar = $('#pushModeBar');
  if (modeBar) {
    modeBar.querySelectorAll('button').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.pushmode === state.pushMode);
      btn.addEventListener('click', () => {
        state.pushMode = btn.dataset.pushmode;
        modeBar.querySelectorAll('button').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        renderPushArchive();
      });
    });
  }
  renderPushArchive();
}

function renderPushArchive() {
  const list = $('#pushArchiveList');
  const meta = $('#pushMeta');
  const archive = (typeof PUSH_ARCHIVE !== 'undefined' && Array.isArray(PUSH_ARCHIVE)) ? PUSH_ARCHIVE : [];
  if (meta) meta.innerHTML = `共 <b>${archive.length}</b> 份存档 · 每天 12:00 自动新增 · 每份严格显示截至当日的内容`;
  if (!archive.length) {
    list.innerHTML = '<div class="notice-bar" style="margin-top:14px">暂无存档，推送生成后将自动出现在这里。</div>';
    return;
  }
  const today = (typeof dateInfo === 'function') ? dateInfo() : null;
  const cardHtml = (a, i) => {
    const tag = i === 0 ? '<span class="pa-new">最新</span>' : '';
    const isToday = today && `${today.y}-${String(today.m).padStart(2,'0')}-${String(today.d).padStart(2,'0')}` === a.date;
    const pdfFile = a.file.replace(/\.html$/, '.pdf');
    return `<div class="push-card${isToday ? ' is-today' : ''}" role="link" tabindex="0" data-open="${encodeURIComponent(a.file)}">
      <div class="pa-date">
        <div class="pa-day">${a.d}</div>
        <div class="pa-ym">${a.y}.${String(a.m).padStart(2,'0')}</div>
      </div>
      <div class="pa-body">
        <div class="pa-title">${a.label}${tag}${isToday ? '<span class="pa-today">今天</span>' : ''}</div>
        <div class="pa-desc">当日金句 · 理论日课 · 截至当日时政要闻 · 当日新增政策 · 热点词</div>
      </div>
      <div class="pa-open">
        <span>查看推送 ↗</span>
        <a class="pa-pdf" href="${pdfFile}" download title="下载本期 PDF" aria-label="下载 PDF">📄 下载PDF</a>
      </div>
    </div>`;
  };
  if (state.pushMode === 'week') {
    const groups = new Map();
    archive.forEach((a, i) => {
      const dt = new Date(a.y, a.m - 1, a.d);
      dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7)); // 周一
      const key = `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ a, i });
    });
    list.innerHTML = Array.from(groups.entries()).map(([key, arr]) => `
      <div class="week-block">
        <div class="week-hd">${key} 起当周 · <b>${arr.length}</b> 份推送</div>
        ${arr.map(x => cardHtml(x.a, x.i)).join('')}
      </div>`).join('');
  } else {
    list.innerHTML = archive.map(cardHtml).join('');
  }
  // 卡片整体点击/回车打开推送；点击 PDF 下载按钮时不触发（download 链接本身不冒泡干扰）
  list.querySelectorAll('.push-card').forEach(card => {
    const open = () => { const u = card.getAttribute('data-open'); if (u) window.open(u, '_blank', 'noopener'); };
    card.addEventListener('click', e => { if (e.target.closest('.pa-pdf')) return; open(); });
    card.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
  });
}

/* ---------- 返回顶部 ---------- */
function initBackTop() {
  const btn = $('#backTop');
  const main = $('.main');
  const onScroll = () => {
    const top = main && main.scrollTop !== undefined ? main.scrollTop : (document.documentElement.scrollTop || window.scrollY);
    btn.classList.toggle('show', top > 240);
  };
  if (main) main.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  btn.addEventListener('click', () => {
    if (main && main.scrollTop !== undefined) main.scrollTo({ top: 0, behavior: 'smooth' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
  onScroll();
}

/* ---------- 进度存储（localStorage） ---------- */
const PROG_KEY = 'juanguan_shenlun_progress_v1';
function loadProgress() {
  try {
    return Object.assign({ studied: [], read: [], fav: [] }, JSON.parse(localStorage.getItem(PROG_KEY) || '{}'));
  } catch (e) { return { studied: [], read: [], fav: [] }; }
}
function saveProgress(p) {
  try { localStorage.setItem(PROG_KEY, JSON.stringify(p)); } catch (e) {}
}
let progress = loadProgress();
function toggleProgress(kind, id) {
  const arr = progress[kind] || (progress[kind] = []);
  const i = arr.indexOf(id);
  if (i >= 0) arr.splice(i, 1); else arr.push(id);
  saveProgress(progress);
  if (typeof renderProgress === 'function') renderProgress();
  return i < 0;
}

/* ---------- 军转特色 & 北京市情 ---------- */
function specialCardHtml(x, isBJ) {
  return `<div class="special-card${isBJ ? ' bj' : ''}" data-id="${x.id}">
      <div class="sc-head">
        <span class="sc-level">${x.level}</span>
        <span class="sc-tag">${x.tag}</span>
        <span class="sc-date">${x.date}</span>
      </div>
      <div class="sc-title">${x.title}</div>
      <div class="mc-points executive">${x.points.map(p => '· ' + p).join('<br>')}</div>
      <div class="sc-use"><b>申论应用：</b>${x.use}</div>
      <a class="sc-link" href="${x.link.url}" target="_blank" rel="noopener">${x.link.label} ↗</a>
    </div>`;
}
function renderSpecialList(container, items, isBJ) {
  const box = $(container);
  if (!box) return;
  box.className = 'panel mt special-list';
  box.innerHTML = items.map(x => specialCardHtml(x, isBJ)).join('');
}
function initMil() {
  const box = $('#milList');
  if (!box) return;
  box.className = 'panel mt special-list';
  const groups = [
    { name: '政策法规与权益保障', desc: '退役军人保障法、安置条例、双拥优待与强军思想', match: t => /权益保障|安置政策|双拥工作|服务保障/.test(t) },
    { name: '北京军转安置考情', desc: '统考笔试、直通安置、双选面试、名额岗位与成绩公示', match: t => /考情|双选面试|名额岗位|成绩公示/.test(t) },
    { name: '军转要闻与国防建设', desc: '官网每日抓取的军转动态、国防现代化与安全主题', match: () => true }
  ];
  const sorted = (MIL_DATA || []).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const used = new Set();
  box.innerHTML = groups.map(g => {
    const arr = sorted.filter(x => !used.has(x.id) && g.match(x.tag || ''));
    arr.forEach(x => used.add(x.id));
    return `<div class="spec-group"><div class="spec-group-hd"><b>${g.name}</b><span>${arr.length} 条 · ${g.desc}</span></div>${arr.map(x => specialCardHtml(x, false)).join('')}</div>`;
  }).join('');
  if (typeof MIL_CASES !== 'undefined') {
    box.insertAdjacentHTML('beforeend', '<div class="panel mt" style="border-left:4px solid #9c1c1c"><div style="font-size:15px;font-weight:700;color:#7d1414;margin-bottom:4px">军旅经历 · 申论转化示例</div><div style="font-size:12px;color:#888;margin-bottom:12px">把部队真实经历转化为阅卷认可的论证语言：场景 → 转化角度 → 可用分论点 → 示范句。</div>' +
      MIL_CASES.map(c => '<div class="special-card" style="margin-bottom:10px"><div class="sc-title">' + c.scene + '</div><div class="mc-points executive">· 转化角度：' + c.transfer + '<br>· 可用分论点：' + c.thesis + '<br>· 示范句：' + c.demo + '</div><div class="sc-use"><b>适用主题：</b>' + c.tags + '</div></div>').join('') + '</div>');
  }
}
function initBj() {
  renderSpecialList('#bjList', BJ_DATA, true);
  const box = $('#bjList');
  if (!box) return;
  const di = (typeof dateInfo === 'function') ? dateInfo() : { y: new Date().getFullYear(), m: new Date().getMonth() + 1 };
  const monthPrefix = `${di.y}-${String(di.m).padStart(2, '0')}`;
  const DISTRICT_RE = /东城区|西城区|朝阳区|海淀区|丰台区|石景山区|通州区|昌平区|顺义区|房山区|门头沟区|平谷区|怀柔区|密云区|延庆区|大兴区/;
  const NOISE_RE = /清单|揭榜|征集|申报|名单|征求意见|项目指南|遴选|认定|复核|备案|年检/;
  const latest = MATERIALS.filter(m => m.level === 2 && (/北京/.test(m.title + m.org) || /北京/.test(m.link && m.link.label || '')) && m.date.startsWith(monthPrefix) &&
      !DISTRICT_RE.test(m.title) && !NOISE_RE.test(m.title))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 8);
  box.insertAdjacentHTML('beforebegin', `<div class="panel" style="margin-top:14px;border-left:4px solid #2c5d8f"><div style="font-size:15px;font-weight:700;color:#2c5d8f;margin-bottom:4px">本月北京新政策 · 与材料库实时联动</div><div style="font-size:12px;color:#888;margin-bottom:10px">${di.y}年${di.m}月已入库的北京市级公文，可直接作为本地化论据与政策依据。</div>${latest.length ? latest.map(m => `<div class="duo-card bj" style="margin-bottom:8px;cursor:default"><div class="duo-meta"><span>${m.type}</span><span>${m.date}</span></div><div class="duo-title">${m.title}</div><a class="sc-link" href="${m.link.url}" target="_blank" rel="noopener">${m.link.label} ↗</a></div>`).join('') : '<div style="font-size:12px;color:#888">本月暂无新入库北京市级公文。</div>'}</div>`);
}

/* ---------- 政策时间轴 ---------- */
/* ---------- 政策时间轴：全量公文 · 按机构/领域/月份筛选 · 分月呈现 ---------- */
const TL_ORG_NAME = { central: '中共中央·国务院', npc: '全国人大', ministry: '中央部委', beijing: '北京市' };
const TL_DOMAIN_NAME = { economy: '经济建设', politics: '政治建设', culture: '文化建设', social: '社会建设', eco: '生态文明' };
function tlOrgOf(m) {
  const o = String(m.org || '');
  if (/北京市|北京/.test(o)) return 'beijing';
  if (/全国人大|全国人民代表大会|中华人民共和国主席/.test(o)) return 'npc';
  if (/中共中央|国务院|中央军委|中央纪委/.test(o)) return 'central';
  return 'ministry';
}
function initTimeline() {
  const box = $('#timelineList');
  if (!box) return;
  box.className = 'panel mt';
  const months = Array.from(new Set(MATERIALS.map(m => String(m.date || '').slice(0, 7)).filter(Boolean))).sort().reverse();
  const monthSel = $('#tlMonth');
  if (monthSel) months.forEach(ym => {
    const opt = document.createElement('option');
    opt.value = ym;
    opt.textContent = ym.replace('-', '年') + '月';
    monthSel.appendChild(opt);
  });
  const types = Array.from(new Set(MATERIALS.map(m => String(m.type || '').trim()).filter(Boolean))).sort();
  const typeSel = $('#tlType');
  if (typeSel) types.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t; opt.textContent = t;
    typeSel.appendChild(opt);
  });
  const orgCount = { central: 0, npc: 0, ministry: 0, beijing: 0 };
  const dates = MATERIALS.map(m => String(m.date || '')).filter(Boolean).sort();
  MATERIALS.forEach(m => { orgCount[tlOrgOf(m)]++; });
  const stats = $('#timelineStats');
  if (stats) stats.innerHTML = `
    <div class="map-metrics">
      <div><b>${MATERIALS.length}</b><span>全量公文（不含新闻）</span></div>
      <div><b>${types.length}</b><span>公文文种</span></div>
      <div><b>${orgCount.central}</b><span>中共中央·国务院</span></div>
      <div><b>${orgCount.npc}</b><span>全国人大法律决定</span></div>
      <div><b>${orgCount.ministry + orgCount.beijing}</b><span>中央部委 ${orgCount.ministry} · 北京市 ${orgCount.beijing}</span></div>
    </div>
    <div style="font-size:12px;color:var(--ink-2)">覆盖区间：<b>${dates[0] || '-'}</b> 至 <b>${dates[dates.length - 1] || '-'}</b> · 共 <b>${months.length}</b> 个月 · 全部公文均附官方原文链接</div>`;
  const cov = $('#timelineCoverage');
  const ledger = typeof FETCH_LEDGER !== 'undefined' ? FETCH_LEDGER : null;
  if (cov && ledger) {
    const ok = (ledger.sources || []).filter(s => s.ok).length;
    const audit = ledger.policyAudit || {};
    cov.innerHTML = `
      <div class="map-h">每日官网抓取源覆盖（${ok}/${(ledger.sources || []).length} 实测成功）</div>
      <div class="pulse-srcs">${(ledger.sources || []).map(s =>
        `<span class="pulse-src ${s.ok ? 'ok' : 'bad'}">${s.name}<b>${s.ok ? '近7日 ' + s.recent + ' 条' : '失败'}</b></span>`).join('')}</div>
      <div class="pulse-note">中国政府网「最新政策」全库核查：2026-06-01 以来共 <b>${audit.totalSinceJune || 0}</b> 条中央顶层文件，已覆盖 <b>${audit.covered || 0}</b> 条，待核实补充 <b>${audit.missing || 0}</b> 条。覆盖审计每日随抓取自动运行，杜绝漏抓。</div>`;
  }
  const render = () => {
    const kw = state.tlKeyword.trim().toLowerCase();
    let list = MATERIALS.filter(m => {
      if (state.tlOrg !== 'all' && tlOrgOf(m) !== state.tlOrg) return false;
      if (state.tlDomain !== 'all' && m.domain !== state.tlDomain) return false;
      if (state.tlMonth !== 'all' && String(m.date || '').slice(0, 7) !== state.tlMonth) return false;
      if (state.tlType !== 'all' && String(m.type || '') !== state.tlType) return false;
      if (kw && !(m.title + ' ' + (m.org || '') + ' ' + (m.keyword || '')).toLowerCase().includes(kw)) return false;
      return true;
    }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
    const meta = $('#tlMeta');
    if (meta) meta.textContent = `共 ${list.length} 份公文（仅公文文种，不含新闻/讲话）` +
      (state.tlOrg !== 'all' ? ' · ' + TL_ORG_NAME[state.tlOrg] : '') +
      (state.tlDomain !== 'all' ? ' · ' + TL_DOMAIN_NAME[state.tlDomain] : '') +
      (state.tlMonth !== 'all' ? ' · ' + state.tlMonth : '') +
      (state.tlType !== 'all' ? ' · 文种：' + state.tlType : '');
    if (!list.length) { box.innerHTML = '<div class="notice-bar">当前筛选条件下暂无公文，请重置筛选。</div>'; return; }
    const groups = new Map();
    list.forEach(m => {
      const ym = String(m.date || '').slice(0, 7) || '其他';
      if (!groups.has(ym)) groups.set(ym, []);
      groups.get(ym).push(m);
    });
    box.innerHTML = Array.from(groups.entries()).map(([ym, arr]) => `
      <div class="tl-month-hd">${ym.replace('-', '年')}月 <span>${arr.length} 份</span></div>
      <div class="timeline-wrap">${arr.map(m => {
        const o = tlOrgOf(m), url = m.link && m.link.url;
        return `<div class="tl-item">
          <div class="tl-meta">
            <span class="tl-kind k-${o}">${TL_ORG_NAME[o]}</span>
            <span class="tl-date">${m.date}</span>
            <span class="tl-org">${m.org || ''}</span>
            <span class="tl-kind k-type">${m.type || '公文'}</span>
            <span class="tl-kind k-domain">${TL_DOMAIN_NAME[m.domain] || ''}</span>
          </div>
          <div class="tl-title">${url ? `<a href="${url}" target="_blank" rel="noopener">${m.title} ↗</a>` : m.title}</div>
        </div>`;
      }).join('')}</div>`).join('');
  };
  const bind = (sel, key, ev) => { const el = $(sel); if (el) el.addEventListener(ev, e => { state[key] = e.target.value; render(); }); };
  bind('#tlOrg', 'tlOrg', 'change');
  bind('#tlDomain', 'tlDomain', 'change');
  bind('#tlMonth', 'tlMonth', 'change');
  bind('#tlType', 'tlType', 'change');
  bind('#tlKeyword', 'tlKeyword', 'input');
  const reset = $('#tlReset');
  if (reset) reset.addEventListener('click', () => {
    state.tlOrg = 'all'; state.tlDomain = 'all'; state.tlMonth = 'all'; state.tlType = 'all'; state.tlKeyword = '';
    $('#tlOrg').value = 'all'; $('#tlDomain').value = 'all'; $('#tlMonth').value = 'all'; $('#tlType').value = 'all'; $('#tlKeyword').value = '';
    render();
  });
  render();
}

/* ---------- 进度看板 ---------- */
function ringSvg(done, total, color) {
  const pct = total ? Math.round(done / total * 100) : 0;
  const r = 32, c = 2 * Math.PI * r;
  const off = c * (1 - pct / 100);
  return `<svg class="pg-ring" viewBox="0 0 80 80">
    <circle cx="40" cy="40" r="${r}" fill="none" stroke="#eee" stroke-width="7"/>
    <circle cx="40" cy="40" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${off}" transform="rotate(-90 40 40)"/>
    <text x="40" y="45" text-anchor="middle" font-size="16" font-weight="700" fill="#2b2b2b">${pct}%</text>
  </svg>`;
}
function renderProgress() {
  const box = $('#progressPanel');
  if (!box) return;
  box.className = 'panel mt';
  const outlineTotal = OUTLINE_DAYS.length, qaTotal = QA_DAYS.length, quoteTotal = QUOTES.length, matTotal = MATERIALS.length;
  const studiedO = progress.studied.filter(x => x.startsWith('o-')).length;
  const studiedQ = progress.studied.filter(x => x.startsWith('q-')).length;
  box.innerHTML = `
    <div class="progress-grid">
      <div class="pg-box">${ringSvg(studiedO, outlineTotal, '#9c1c1c')}<div class="pg-label">纲要日课</div><div class="pg-sub">已学 ${studiedO} / ${outlineTotal} 课</div></div>
      <div class="pg-box">${ringSvg(studiedQ, qaTotal, '#8e44ad')}<div class="pg-label">问答日课</div><div class="pg-sub">已学 ${studiedQ} / ${qaTotal} 课</div></div>
      <div class="pg-box">${ringSvg(progress.fav.length, quoteTotal, '#b8912f')}<div class="pg-label">金句收藏</div><div class="pg-sub">已收藏 ${progress.fav.length} / ${quoteTotal} 条</div></div>
      <div class="pg-box">${ringSvg(progress.read.length, matTotal, '#2c5d8f')}<div class="pg-label">公文已读</div><div class="pg-sub">已读 ${progress.read.length} / ${matTotal} 份</div></div>
    </div>
    <div class="pg-detail">
      <p>学习记录保存在<b>本机浏览器</b>，刷新或离线打开都不丢失，换设备不共享。</p>
      <p>在<b>每日金句</b>页点击收藏、在<b>材料库</b>点击"标记已读"、在<b>理论日课</b>点击"标记已学"，进度会自动同步到这里。</p>
    </div>
    <div class="pg-actions">
      <button class="pg-btn" id="pgGoStudy">去学习日课</button>
      <button class="pg-btn" id="pgGoQuotes">去金句页</button>
      <button class="pg-btn" id="pgGoLib">去材料库</button>
      <button class="pg-btn danger" id="pgReset">清空进度</button>
    </div>`;
  $('#pgGoStudy').addEventListener('click', () => switchView('study'));
  $('#pgGoQuotes').addEventListener('click', () => switchView('quotes'));
  $('#pgGoLib').addEventListener('click', () => switchView('library'));
  $('#pgReset').addEventListener('click', () => {
    progress = { studied: [], read: [], fav: [] };
    saveProgress(progress);
    renderProgress();
  });
}
function initProgress() { renderProgress(); }

/* ---------- 启动 ---------- */
document.addEventListener('DOMContentLoaded', () => {
  initNav();
  renderDailyNew();
  initNavCenter();
  initPush();
  initBackTop();
  initHome();
  initSpeeches();
  initAffairs();
  initLibrary();
  initTopics();
  initStats();
  initTimeline();
  initMil();
  initBj();
  initProgress();
  initHotwords();
  initQuotes();
  initStudy();
  // 本机访问计数（静态网页无服务器，本地浏览器统计）
  (function initHitCount() {
    const el = document.getElementById('hitCount');
    if (!el) return;
    try {
      const n = (Number(localStorage.getItem('jy_sm_hits')) || 0) + 1;
      localStorage.setItem('jy_sm_hits', String(n));
      el.textContent = n;
    } catch (e) { el.textContent = '—'; }
  })();
  // 最后按地址栏恢复视图（刷新/从原文链接返回时停留在原栏目）
  initHashNav();
});
