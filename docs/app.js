'use strict';
/* 가계부 — 오프라인 PWA. 모든 데이터는 이 기기(localStorage)에만 저장됩니다. */
const APP_VERSION = '1.9.1';
/** 이 화면 코드가 필요로 하는 안드로이드 앱 본체 versionCode (바로 업데이트 묶음에 기록, tools/make-ota.js) */
const MIN_NATIVE = 6;
const STORE_KEY = 'gagyebu.v1';
/** 안드로이드 앱(APK) 안에서 실행될 때만 존재하는 네이티브 연결 */
const NATIVE = window.GagyebuNative || null;
const NP = window.GagyebuNotif;
const APK_URL = 'https://khseong0418-star.github.io/gagyebu/gagyebu.apk';
/** KB Pay(카드 앱)·KB스타뱅킹 패키지 이름 — 같은 결제를 둘 다 알려 주면 KB Pay 것으로 기록 (PREFER) */
const KB_PAY = 'com.kbcard.cxh.appcard', KB_STAR = 'com.kbstar.kbbank';
/** 인식 기록 보관 건수 */
const NOTIF_MAX = 200;

/* ================= 분석용 기록 (화면 코드 쪽) ================= */
// 앱 열기·알림 처리 묶음·오류 같은 사건을 이 폰에만 최근 300개 남김. '분석용 로그 보내기'를 누를 때만 밖으로 나감
const DIAG_KEY = 'gagyebu.diag';
function diagEv(ev, d) {
  try {
    const a = JSON.parse(localStorage.getItem(DIAG_KEY) || '[]');
    a.push(d === undefined ? { t: Date.now(), ev } : { t: Date.now(), ev, d: String(d).slice(0, 300) });
    localStorage.setItem(DIAG_KEY, JSON.stringify(a.slice(-300)));
  } catch {}
}
function diagEvents() {
  try { return JSON.parse(localStorage.getItem(DIAG_KEY) || '[]'); } catch { return []; }
}
window.addEventListener('error', e => diagEv('error', `${e.message} @${String(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}`));
window.addEventListener('unhandledrejection', e => diagEv('error', `promise: ${(e.reason && (e.reason.stack || e.reason.message)) || e.reason}`));

/* ================= 유틸 ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const todayStr = () => ymd(new Date());
const ymOf = s => s.slice(0, 7);
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dim = (y, m) => new Date(y, m, 0).getDate();
const WD = ['일', '월', '화', '수', '목', '금', '토'];
function addMonths(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}
const monthLabel = ym => `${Number(ym.slice(0, 4))}년 ${Number(ym.slice(5, 7))}월`;
const sortTx = (a, b) => b.date.localeCompare(a.date) || (b.time || '').localeCompare(a.time || '') || (b.created || 0) - (a.created || 0);
const hmOf = ts => { const d = new Date(ts); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const nowHM = () => hmOf(Date.now());
const validHM = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
/** 내역의 상세 내용 (여러 줄 자유 입력) */
const DETAIL_MAX = 500;
const cleanDetail = s => String(s || '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/(\S)[ \t]{2,}/g, '$1 ').replace(/\n{3,}/g, '\n\n').trim().slice(0, DETAIL_MAX);
const oneLine = s => String(s || '').replace(/\s+/g, ' ').trim();
/** 상세 칸 위의 태그: 누르면 상세에 #태그가 들어가고 다시 누르면 빠짐 */
const TAG_MAX = 15, TAGS_MAX = 40;
const DEFAULT_TAGS = ['업무', '정산필요', '회식', '가족', '친구'];
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cleanTag = s => String(s || '').replace(/[\s#]+/g, '').slice(0, TAG_MAX);
const hasTag = (text, tag) => new RegExp(`(^|\\s)#${escRe(tag)}(?=\\s|$)`).test(text);
/** 상세에 직접 쓴 #태그들 (#05-12 같은 주소·번호처럼 숫자로 시작하면 제외) */
const tagsIn = text => [...String(text || '').matchAll(/(?:^|\s)#([^\s#]+)/g)]
  .map(m => m[1].replace(/[.,!?;:)\]}'"]+$/, '')).filter(t => t && !/^\d/.test(t) && t.length <= TAG_MAX);
function toggleTag(text, tag) {
  const e = escRe('#' + tag);
  if (hasTag(text, tag)) {
    // 줄 맨 앞이면 뒤 공백, 아니면 앞 공백과 함께 지움
    const a = text.replace(new RegExp(`(^|\\n)${e}(?=\\s|$)[ \\t]*`), '$1');
    return a !== text ? a : text.replace(new RegExp(`[ \\t]+${e}(?=\\s|$)`), '');
  }
  const b = text.replace(/[ \t]+$/, '');
  return `${b}${b && !b.endsWith('\n') ? ' ' : ''}#${tag} `;
}
/** 이번 실행 중에 지운 태그 (지운 태그가 든 내역을 저장할 때 다시 생기지 않게) */
const tagsRemoved = new Set();
function addTag(tag) {
  if (!tag || S.tags.includes(tag)) return false;
  if (S.tags.length >= TAGS_MAX) { toast(`태그는 ${TAGS_MAX}개까지 만들 수 있어요`); return false; }
  S.tags.push(tag);
  tagsRemoved.delete(tag);
  return true;
}
/** 태그 목록에서 지우고 되돌리기 알림 (지난 내역의 상세 글은 그대로) */
function removeTag(tag, after) {
  const i = S.tags.indexOf(tag);
  if (i < 0) return;
  S.tags.splice(i, 1);
  tagsRemoved.add(tag);
  after();
  toast(`#${tag} 태그를 지웠어요`, {
    label: '되돌리기',
    fn: () => {
      if (!S.tags.includes(tag)) S.tags.splice(Math.min(i, S.tags.length), 0, tag);
      tagsRemoved.delete(tag);
      after();
    },
  });
}
/** 상세에 새로 쓴 #태그를 태그 목록에 추가 (원래 있던 태그·방금 지운 태그는 제외) */
function learnTags(text, before = '') {
  const old = new Set(tagsIn(before));
  for (const t of tagsIn(text)) {
    if (!old.has(t) && !tagsRemoved.has(t) && !S.tags.includes(t) && S.tags.length < TAGS_MAX) S.tags.push(t);
  }
}
/** 목록에서 상세 미리보기 (#태그는 색으로 구분) */
const detailHtml = s => esc(oneLine(s)).replace(/(^|\s)(#[^\s#&<]+)/g, '$1<b class="tg">$2</b>');
/** 상세 입력칸 위 태그 칩 */
/**
 * 끌어서 순서 바꾸기 (터치·마우스 공통).
 * handle이 있으면 손잡이를 누르는 즉시, 없으면 항목을 길게 눌러서(0.35초) 시작합니다.
 * 끄는 동안 손가락이 지나가는 자리로 항목이 바로 옮겨지고, 놓으면 onDrop(항목들 순서)를 부릅니다.
 */
function dragSort(box, { item, handle = null, axis = 'y', onDrop }) {
  let drag = null, wait = null, swallowUntil = 0;
  const stopWait = () => { if (wait) { clearTimeout(wait.timer); wait = null; } };
  const move = e => {
    if (wait && Math.hypot(e.clientX - wait.x, e.clientY - wait.y) > 8) { stopWait(); unlisten(); }
    if (!drag || e.pointerId !== drag.id) return;
    e.preventDefault();
    const hit = document.elementFromPoint(e.clientX, e.clientY);
    const over = hit && hit.closest(item);
    if (!over || over === drag.el || over.parentNode !== drag.el.parentNode) return;
    const r = over.getBoundingClientRect();
    const after = axis === 'x' ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    over.parentNode.insertBefore(drag.el, after ? over.nextSibling : over);
  };
  const up = e => {
    stopWait();
    unlisten();
    if (!drag || (e && e.pointerId !== drag.id)) return;
    const el = drag.el;
    drag = null;
    el.classList.remove('dragging');
    box.classList.remove('sorting');
    swallowUntil = Date.now() + 400; // 놓을 때 생기는 '누름'으로 태그가 켜지거나 꺼지지 않게
    onDrop($$(item, el.parentNode));
  };
  const listen = () => {
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const unlisten = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
  };
  const begin = (el, id) => {
    drag = { el, id };
    el.classList.add('dragging');
    box.classList.add('sorting');
  };
  box.addEventListener('pointerdown', e => {
    if (drag || wait || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const el = e.target.closest(item);
    if (!el || !box.contains(el)) return;
    if (handle) {
      if (!e.target.closest(handle)) return;
      e.preventDefault();
      begin(el, e.pointerId);
      listen();
      return;
    }
    wait = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { wait = null; begin(el, e.pointerId); }, 350) };
    listen();
  });
  // 끄는 동안 화면이 스크롤되지 않게 (길게 누른 뒤 움직일 때)
  box.addEventListener('touchmove', e => { if (drag) e.preventDefault(); }, { passive: false });
  box.addEventListener('contextmenu', e => { if (drag || wait) e.preventDefault(); });
  box.addEventListener('click', e => { if (Date.now() < swallowUntil) { e.stopPropagation(); e.preventDefault(); } }, true);
}

function mountTags(box, ta) {
  let delMode = false; // '✕ 삭제'를 누르면 태그를 눌러 지우는 상태
  const draw = () => {
    if (!S.tags.length) delMode = false;
    box.classList.toggle('del-mode', delMode);
    box.innerHTML = delMode
      ? S.tags.map(t => `<button type="button" class="chip sm tag-del" data-tag-del="${esc(t)}" aria-label="#${esc(t)} 태그 삭제">#${esc(t)}<span class="x">✕</span></button>`).join('') +
        '<button type="button" class="chip sm on" data-tag-mode>완료</button>'
      : S.tags.map(t => `<button type="button" class="chip sm ${hasTag(ta.value, t) ? 'on' : ''}" data-tag="${esc(t)}">#${esc(t)}</button>`).join('') +
        '<button type="button" class="chip sm tag-add" data-tag-add>＋ 새 태그</button>' +
        (S.tags.length ? '<button type="button" class="chip sm tag-add" data-tag-mode>✕ 삭제</button>' : '');
  };
  const setText = v => {
    if (v.length > DETAIL_MAX) { toast(`상세는 ${DETAIL_MAX}자까지 쓸 수 있어요`); return; }
    ta.value = v;
    ta.dispatchEvent(new Event('input')); // 높이 맞춤 + 칩 다시 그림
  };
  box.addEventListener('click', e => {
    const b = e.target.closest('[data-tag], [data-tag-add], [data-tag-del], [data-tag-mode]');
    if (!b) return;
    if (b.dataset.tag !== undefined) { setText(toggleTag(ta.value, b.dataset.tag)); return; }
    if (b.dataset.tagMode !== undefined) { delMode = !delMode; draw(); return; }
    if (b.dataset.tagDel !== undefined) { removeTag(b.dataset.tagDel, () => { save(); draw(); }); return; }
    // 새 태그: 칩 자리에 입력칸을 띄움
    const inp = document.createElement('input');
    Object.assign(inp, { className: 'input tag-in', maxLength: TAG_MAX + 1, placeholder: '새 태그', enterKeyHint: 'done', autocomplete: 'off' });
    b.replaceWith(inp);
    inp.focus();
    let done = false;
    const finish = ok => {
      if (done) return;
      done = true;
      const t = ok ? cleanTag(inp.value) : '';
      if (t && (S.tags.includes(t) || addTag(t))) {
        save();
        if (!hasTag(ta.value, t)) setText(toggleTag(ta.value, t));
      }
      draw();
    };
    inp.addEventListener('keydown', e2 => {
      if (e2.key === 'Enter') { e2.preventDefault(); finish(true); }
      else if (e2.key === 'Escape') { e2.preventDefault(); e2.stopPropagation(); finish(false); }
    });
    inp.addEventListener('blur', () => finish(true));
  });
  ta.addEventListener('input', draw);
  // 태그를 길게 눌러 끌면 순서 변경
  dragSort(box, {
    item: '[data-tag]',
    axis: 'x',
    onDrop: els => {
      const order = els.map(el => el.dataset.tag);
      if (order.join('\n') !== S.tags.join('\n')) {
        S.tags = [...order, ...S.tags.filter(t => !order.includes(t))];
        save();
      }
      draw();
    },
  });
  draw();
}
/** 여러 줄 입력칸이 내용에 맞게 늘어나게 */
function autoGrow(ta) {
  if (!ta) return;
  const fit = () => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 2 + 'px'; };
  ta.addEventListener('input', fit);
  requestAnimationFrame(fit);
}

const ICON = {
  left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M19 12H5M11 18l-6-6 6-6"/></svg>',
  close: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  grip: '<svg viewBox="0 0 24 24"><path d="M5 8h14M5 12h14M5 16h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16v4z"/></svg>',
  check: '<svg viewBox="0 0 24 24" style="color:var(--accent-ink)"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
  bell: '<svg viewBox="0 0 24 24"><path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg>',
};

/* ================= 통화 ================= */
// 사용하는 통화 (기본 통화·입력 통화·환율 모두 이 목록만)
const CUR = {
  SGD: { name: '싱가포르 달러', sym: 'S$', dec: 2 },
  KRW: { name: '대한민국 원', sym: '원', dec: 0, suffix: true },
  USD: { name: '미국 달러', sym: 'US$', dec: 2 },
};
const curOf = code => CUR[code] || { name: code, sym: `${code} `, dec: 2 };
const cur = () => curOf(S.settings.currency);
const fmtNum = (n, dec = cur().dec) => Math.abs(n).toLocaleString('ko-KR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
/** 금액과 단위 사이 띄어쓰기 (줄이 바뀌어도 금액과 단위가 떨어지지 않게 줄바꿈 없는 공백) */
const CUR_GAP = ' ';
/** 아무 통화나 표시 (예: fmtCur(12000, 'KRW') → 12,000 원, fmtCur(5, 'SGD') → S$ 5.00) */
function fmtCur(n, code, { plus = false } = {}) {
  const c = curOf(code), sym = c.sym.trim();
  const sign = n < 0 ? '-' : plus && n > 0 ? '+' : '';
  return c.suffix ? `${sign}${fmtNum(n, c.dec)}${CUR_GAP}${sym}` : `${sign}${sym}${CUR_GAP}${fmtNum(n, c.dec)}`;
}
/** 기본 통화로 표시 */
const money = (n, opts) => fmtCur(n, S.settings.currency, opts);
/** 통화 기호를 살짝 작고 가볍게 표시하는 HTML 금액 */
function moneyHtml(n, { plus = false } = {}) {
  const c = cur(), sym = c.sym.trim();
  const sign = n < 0 ? '-' : plus && n > 0 ? '+' : '';
  const num = fmtNum(n, c.dec);
  return c.suffix
    ? `${sign}${num}<span class="cur-u suf">${esc(sym)}</span>`
    : `${sign}<span class="cur-u pre">${esc(sym)}</span>${num}`;
}
const netMoneyHtml = n => (n < -0.005 ? `+${moneyHtml(-n)}` : moneyHtml(Math.max(0, n)));
const trim1 = v => String(Math.round(v * 10) / 10);
function compact(n) {
  const c = cur(), a = Math.abs(n);
  if (c.dec === 0) {
    if (a >= 1e8) return trim1(a / 1e8) + '억';
    if (a >= 1e6) return Math.round(a / 1e4).toLocaleString('ko-KR') + '만';
    if (a >= 1e4) return trim1(a / 1e4) + '만';
    return Math.round(a).toLocaleString('ko-KR');
  }
  if (a >= 1e6) return trim1(a / 1e6) + 'M';
  if (a >= 1e4) return Math.round(a / 1e3) + 'k';
  return Math.round(a).toLocaleString('ko-KR');
}
const roundTo = (v, dec) => { const f = 10 ** dec; return Math.round(v * f) / f; };
const roundCur = v => roundTo(v, cur().dec);
/** 입력 중인 금액 문자열에 천 단위 쉼표를 넣습니다. dec = 소수 자릿수 (원·엔은 0) */
function formatAmountInput(raw, dec = cur().dec) {
  let v = String(raw).replace(/[^0-9.]/g, '');
  if (dec === 0) v = v.split('.')[0]; // 원·엔 등: 소수점 이하는 버림 (점을 지우면 금액이 커짐)
  else {
    const i = v.indexOf('.');
    if (i >= 0) v = v.slice(0, i + 1) + v.slice(i + 1).replace(/\./g, '').slice(0, dec);
  }
  let [ip, fp] = v.split('.');
  ip = (ip || '').replace(/^0+(?=\d)/, '').slice(0, 12);
  const ipf = ip ? Number(ip).toLocaleString('ko-KR') : fp !== undefined ? '0' : '';
  return fp !== undefined ? `${ipf}.${fp}` : ipf;
}
const amountToInput = (n, dec = cur().dec) =>
  n ? formatAmountInput(n.toFixed(dec).replace(/\.?0+$/, m => (m.startsWith('.') ? '' : m)), dec) : '';

/* ---------- 금액 계산기 (금액 칸에 12.5+3×2 같은 식을 쓸 수 있음) ---------- */
const CALC_OP = /[+−×÷]/;
/** 금액 칸 입력을 다듬습니다: 키보드의 - * / 는 − × ÷ 로, 연산자가 이어지면 마지막 것만, 숫자마다 쉼표 */
function formatExpr(raw, dec) {
  const s = String(raw).replace(/\*/g, '×').replace(/\//g, '÷').replace(/-/g, '−').replace(/[^0-9.+−×÷]/g, '')
    .replace(/^[+−×÷]+/, '').replace(/[+−×÷]+(?=[+−×÷])/g, '');
  return s.split(/([+−×÷])/).map((p, i) => (i % 2 ? p : formatAmountInput(p, dec))).join('');
}
/** 금액 칸의 값(숫자나 계산식) → 금액. 곱하기·나누기 먼저, 끝에 남은 연산자는 무시. 계산할 수 없으면 NaN */
function calcValue(raw, dec) {
  const p = String(raw).replace(/,/g, '').split(/([+−×÷])/);
  if (p.length > 1 && p[p.length - 1] === '') p.splice(-2);
  if (p.some((x, i) => !(i % 2) && !/^(\d+\.?\d*|\.\d+)$/.test(x))) return NaN;
  const terms = [Number(p[0])];
  for (let i = 1; i < p.length; i += 2) {
    const n = Number(p[i + 1]);
    if (p[i] === '×') terms[terms.length - 1] *= n;
    else if (p[i] === '÷') terms[terms.length - 1] /= n;
    else terms.push(p[i] === '−' ? -n : n);
  }
  const v = terms.reduce((a, b) => a + b, 0);
  return isFinite(v) ? roundTo(v, dec) + 0 : NaN;
}
/** 금액 칸을 누르면 아래에 + − × ÷ = 줄을 보여 줍니다. dec() = 지금 통화의 소수 자릿수 */
function mountCalc(input, dec, onChange = () => {}) {
  const bar = document.createElement('div');
  bar.className = 'calc';
  bar.hidden = true;
  bar.innerHTML = `<span class="calc-res"></span>${[['+', '더하기'], ['−', '빼기'], ['×', '곱하기'], ['÷', '나누기'], ['=', '계산']]
    .map(([k, l]) => `<button type="button" data-k="${k}" aria-label="${l}"${k === '=' ? ' class="eq"' : ''}>${k}</button>`).join('')}`;
  input.closest('.amount-box').after(bar);
  const res = $('.calc-res', bar);
  const show = () => {
    const d = dec();
    if (!CALC_OP.test(input.value)) { res.className = 'calc-res'; res.textContent = '🧮 계산기'; return; }
    const v = calcValue(input.value, d);
    res.className = `calc-res ${v > 0 ? 'ok' : 'bad'}`;
    res.textContent = v > 0 ? `= ${amountToInput(v, d)}` : isNaN(v) ? '계산할 수 없어요' : '0보다 커야 해요';
  };
  // 쉼표가 들어가거나 빠져도 커서가 같은 숫자 뒤에 남도록
  const apply = (pos = input.selectionStart ?? input.value.length) => {
    const old = input.value;
    const k = old.slice(0, pos).replace(/[^0-9.+\-−×÷*/]/g, '').length;
    const nv = formatExpr(old, dec());
    if (nv !== old) {
      input.value = nv;
      if (document.activeElement === input) {
        let i = 0;
        for (let c = 0; i < nv.length && c < k; i++) if (nv[i] !== ',') c++;
        input.setSelectionRange(i, i);
      }
    }
    show();
    onChange();
  };
  const evaluate = () => {
    if (!CALC_OP.test(input.value)) return;
    const v = calcValue(input.value, dec());
    if (v > 0) { input.value = amountToInput(v, dec()); show(); onChange(); }
  };
  let hideT = 0;
  input.addEventListener('input', () => apply());
  input.addEventListener('focus', () => { clearTimeout(hideT); bar.hidden = false; show(); });
  // 다른 곳을 누르면 식을 계산해 두고, 누른 자리가 밀리지 않게 줄은 조금 뒤에 숨김
  input.addEventListener('blur', () => {
    evaluate();
    hideT = setTimeout(() => { if (document.activeElement !== input) bar.hidden = true; }, 250);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); evaluate(); input.blur(); } });
  show();
  // 버튼을 눌러도 금액 칸에서 포커스가 빠지지 않게 (키보드가 닫히지 않음)
  bar.addEventListener('mousedown', e => { if (e.target.closest('button')) e.preventDefault(); });
  bar.addEventListener('click', e => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    if (document.activeElement !== input) input.focus({ preventScroll: true });
    if (b.dataset.k === '=') { evaluate(); return; }
    const s = input.value, a = input.selectionStart ?? s.length, z = input.selectionEnd ?? s.length;
    input.value = s.slice(0, a) + b.dataset.k + s.slice(z);
    input.setSelectionRange(a + 1, a + 1);
    apply(a + 1);
  });
  return { evaluate, refresh: () => apply() };
}

/* ---------- 환율 (1 기본통화 = rate 외화) ---------- */
/** 기본 통화를 바꾼 뒤 새 환율을 아직 못 받았으면 0 */
const rateOf = code =>
  code === S.settings.currency ? 1 : S.settings.ratesBase === S.settings.currency ? S.settings.rates[code] || 0 : 0;
/** 외화 금액 → 기본 통화 (환율 없으면 null) */
const toBase = (amt, code) => {
  const r = rateOf(code);
  return r > 0 ? roundCur(amt / r) : null;
};
function rateText(code, r = rateOf(code)) {
  const base = S.settings.currency;
  if (!(r > 0)) return '환율 없음';
  const f = v => v.toLocaleString('ko-KR', { maximumFractionDigits: v >= 100 ? 0 : v >= 1 ? 2 : 4 });
  return r >= 1 ? `1 ${base} = ${f(r)} ${code}` : `1 ${code} = ${f(1 / r)} ${base}`;
}
/** 원래 통화로 입력·결제한 금액 표시 */
const origLabel = t => (t.ocur ? fmtCur(t.oamt, t.ocur) : t.orig || '');

/* ================= 데이터 ================= */
const DEFAULT_CATS = {
  expense: [
    ['food', '식비', '🍚'], ['cafe', '음료·간식', '☕'], ['transport', '교통', '🚇'], ['housing', '주거·통신', '🏠'],
    ['living', '생활용품', '🧺'], ['shopping', '쇼핑', '🛍️'], ['health', '의료·건강', '💊'],
    ['beauty', '미용', '💇'], ['leisure', '문화·여가', '🎬'], ['travel', '여행', '✈️'], ['edu', '교육', '📚'], ['gift', '경조사·선물', '🎁'], ['dues', '회비', '🤝'],
    ['parents', '부모님', '👪'], ['etc_e', '기타', '📦'],
  ],
  income: [
    ['salary', '급여', '💼'], ['bonus', '상여', '🎉'], ['interest', '이자·투자', '📈'],
    ['refund', '환급', '🔁'], ['allowance', '용돈', '💌'], ['etc_i', '기타', '💵'],
  ],
};
/** 카테고리별 시그니처 컬러 (c: 차트·막대, l: 라이트 파스텔 배경, d: 다크 딥 틴트) */
const CAT_COLORS = {
  food:      { c: '#f09c38', l: '#fff1db', d: '#362716' },
  cafe:      { c: '#34b388', l: '#e3f7ef', d: '#153027' },
  transport: { c: '#4ba3e3', l: '#e3f2fd', d: '#172b3b' },
  housing:   { c: '#9b72e6', l: '#efe8fd', d: '#2a213d' },
  living:    { c: '#59b5c9', l: '#e2f5f9', d: '#172f35' },
  shopping:  { c: '#ec6d98', l: '#fde7ef', d: '#381d28' },
  health:    { c: '#4caf6e', l: '#e5f6ea', d: '#193020' },
  beauty:    { c: '#d97be3', l: '#f8e9fb', d: '#331f38' },
  leisure:   { c: '#f2785c', l: '#fdebe6', d: '#38211b' },
  travel:    { c: '#3f8ce8', l: '#e4effe', d: '#18283d' },
  edu:       { c: '#6e7be6', l: '#eaecfe', d: '#21243d' },
  gift:      { c: '#e66c6c', l: '#fce8e8', d: '#381e1e' },
  dues:      { c: '#7ea64b', l: '#eef5e3', d: '#242e18' },
  parents:   { c: '#d98c4e', l: '#fbf0e4', d: '#362619' },
  etc_e:     { c: '#8d95a5', l: '#eceef2', d: '#27292e' },
};
const CAT_PALETTE = Object.values(CAT_COLORS).slice(0, -1);
function catColor(id) {
  if (CAT_COLORS[id]) return CAT_COLORS[id];
  let h = 0;
  for (const ch of String(id || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CAT_PALETTE[h % CAT_PALETTE.length];
}
const catStyle = id => {
  const col = catColor(id);
  return `--cat-c:${col.c};--cat-l:${col.l};--cat-d:${col.d}`;
};
const EMOJIS = ['🍚', '🍜', '🍔', '🍱', '☕', '🧋', '🍺', '🍰', '🚇', '🚕', '🚗', '⛽', '🏠', '💡', '📱', '💻',
  '🧺', '🛒', '🛍️', '👕', '💄', '💇', '💊', '🏥', '🏋️', '🎬', '🎮', '🎵', '✈️', '🏨', '📚', '🎓',
  '🎁', '💐', '🤝', '👪', '🐶', '👶', '🔧', '🧾', '💳', '🏦', '📦', '💼', '🎉', '📈', '💰', '🔁', '💌', '💵'];
/**
 * 업데이트로 새로 생긴 기본 카테고리 (catSeed 번호 순). 기존 사용자에게 한 번만 추가하고,
 * 사용자가 지운 뒤에는 다시 넣지 않습니다. after: 그 카테고리 바로 뒤에 넣음 (없으면 '기타' 앞).
 */
const ADDED_CATS = [
  { seed: 1, id: 'parents', name: '부모님', icon: '👪' },
  { seed: 2, id: 'beauty', name: '미용', icon: '💇', after: 'health' },
  // v1.6.2: 모임·동호회 회비
  { seed: 4, id: 'dues', name: '회비', icon: '🤝', after: 'gift' },
];
/**
 * 업데이트로 바뀐 기본 카테고리 정리 (catSeed 번호 순, 기존 사용자에게 한 번만).
 * 이름은 사용자가 바꾸지 않은 기본 이름일 때만 바꿈.
 */
const CAT_STEPS = [
  {
    // v1.5.3: 통신을 주거·관리비에 합쳐 '주거·통신', 카페·간식 → '음료·간식'
    seed: 3,
    run(st) {
      const ex = st.categories.expense;
      const housing = ex.find(c => c.id === 'housing'), phone = ex.find(c => c.id === 'phone');
      if (housing && phone) {
        const move = o => { if (o && o.cat === 'phone') o.cat = 'housing'; };
        st.tx.forEach(move);
        st.recurring.forEach(move);
        st.inbox.forEach(move);
        st.notifLog.forEach(l => { if (l.autoCat === 'phone') l.autoCat = 'housing'; });
        st.categories.expense = ex.filter(c => c !== phone);
        if (housing.name === '주거·관리비') housing.name = '주거·통신';
      } else if (phone && phone.name === '통신') phone.name = '주거·통신'; // 주거를 지웠으면 통신이 이어받음
      else if (housing && housing.name === '주거·관리비') housing.name = '주거·통신';
      const cafe = ex.find(c => c.id === 'cafe');
      if (cafe && cafe.name === '카페·간식') cafe.name = '음료·간식';
    },
  },
];
const CAT_SEED = Math.max(...ADDED_CATS.map(c => c.seed), ...CAT_STEPS.map(s => s.seed));

function defaultState() {
  const mk = list => list.map(([id, name, icon]) => ({ id, name, icon }));
  return {
    version: 1,
    settings: {
      currency: 'SGD', theme: 'system', lastBackup: 0, autoNotif: true, tempDelete: true, notifBlock: [], notifBlockNames: {}, kbPair: 1,
      rates: {}, ratesBase: '', ratesAt: 0, ratesDate: '', ratesSrc: '', catSeed: CAT_SEED,
    },
    categories: { expense: mk(DEFAULT_CATS.expense), income: mk(DEFAULT_CATS.income) },
    methods: ['카드', '현금', '계좌이체'],
    tags: [...DEFAULT_TAGS],
    tx: [],
    recurring: [],
    inbox: [],
    notifLog: [],
  };
}
const validType = t => t === 'income' || t === 'expense';
/** 예전 데이터에 업데이트로 생긴 기본 카테고리를 한 번만 추가 ('기타' 바로 앞에) */
function seedCats(list, seen) {
  const out = [...list];
  for (const c of ADDED_CATS) {
    if (c.seed <= seen || out.some(x => x.id === c.id || x.name === c.name)) continue;
    const after = c.after ? out.findIndex(x => x.id === c.after) : -1;
    const etc = out.findIndex(x => x.name === '기타');
    out.splice(after >= 0 ? after + 1 : etc >= 0 ? etc : out.length, 0, { id: c.id, name: c.name, icon: c.icon });
  }
  return out;
}
function migrate(d) {
  const base = defaultState();
  if (!d || typeof d !== 'object') return base;
  const cats = type => {
    const arr = d.categories && Array.isArray(d.categories[type]) ? d.categories[type] : null;
    const clean = (arr || [])
      .filter(c => c && c.id)
      .map(c => ({ id: String(c.id), name: String(c.name || '이름 없음').slice(0, 20), icon: String(c.icon || '📦').slice(0, 8) }));
    return clean.length ? clean : base.categories[type];
  };
  const num = v => (typeof v === 'number' && isFinite(v) ? v : Number(v) || 0);
  const ds = d.settings || {};
  // v1.6.2에서 카테고리에 두었던 '지출 합계에서 빼기'는 이제 내역마다: 그 카테고리 내역에 옮겨 둠
  const exclCats = new Set((d.categories && Array.isArray(d.categories.expense) ? d.categories.expense : [])
    .filter(c => c && c.excl).map(c => String(c.id)));
  const exclOf = o => (o.excl || exclCats.has(String(o.cat || '')) ? 1 : undefined);
  const rates = {};
  if (ds.rates && typeof ds.rates === 'object')
    for (const [k, v] of Object.entries(ds.rates)) if (CUR[k] && num(v) > 0) rates[k] = num(v);
  const str = (v, n) => String(v ?? '').slice(0, n);
  const currency = CUR[ds.currency] ? ds.currency : base.settings.currency;
  // 원래 통화로 입력한 금액 정보 (없으면 기본 통화로 입력한 것)
  const origFields = o => {
    if (!o.ocur || !(num(o.oamt) > 0)) return {};
    if (CUR[o.ocur]) return { ocur: o.ocur, oamt: num(o.oamt), orate: num(o.orate) || undefined };
    return { orig: `${str(o.ocur, 3)} ${num(o.oamt).toLocaleString('ko-KR')}` };
  };
  const notifBlock = Array.isArray(ds.notifBlock) ? ds.notifBlock.map(p => str(p, 120)).filter(p => p && (ds.kbPair || p !== KB_PAY)) : [];
  const notifBlockNames = {};
  if (ds.notifBlockNames && typeof ds.notifBlockNames === 'object')
    for (const [k, v] of Object.entries(ds.notifBlockNames)) if (notifBlock.includes(k) && v) notifBlockNames[k] = str(v, 40);
  // 기존 인식 기록에서 차단한 앱 이름을 챙겨 둔 뒤, 차단 기록은 로그에서 정리
  const rawNotifLog = Array.isArray(d.notifLog) ? d.notifLog : [];
  for (const l of rawNotifLog) if (l && l.pkg && l.app && notifBlock.includes(l.pkg) && !notifBlockNames[l.pkg]) notifBlockNames[l.pkg] = str(l.app, 40);
  const out = {
    version: 1,
    settings: {
      currency,
      theme: ['system', 'light', 'dark'].includes(ds.theme) ? ds.theme : 'system',
      lastBackup: num(ds.lastBackup),
      autoNotif: ds.autoNotif !== false,
      tempDelete: ds.tempDelete !== false,
      rates,
      // 예전 버전의 수동 환율은 당시 기본 통화 기준
      ratesBase: CUR[ds.ratesBase] ? ds.ratesBase : Object.keys(rates).length ? currency : '',
      ratesAt: num(ds.ratesAt),
      ratesDate: str(ds.ratesDate, 10),
      ratesSrc: str(ds.ratesSrc, 30),
      catSeed: CAT_SEED,
      // v1.5.1: KB Pay 알림을 우선으로 쓰게 되어, 예전에 막아 둔 KB Pay는 한 번 풀어 줌 (그 뒤 다시 막으면 유지)
      notifBlock,
      notifBlockNames,
      kbPair: 1,
    },
    inbox: (Array.isArray(d.inbox) ? d.inbox : [])
      .filter(i => i && i.type === 'expense' && /^\d{4}-\d{2}-\d{2}$/.test(i.date))
      .map(i => ({
        id: str(i.id || uid(), 40), time: num(i.time), type: i.type, cat: str(i.cat, 40), memo: str(i.memo, 60),
        date: i.date, currency: str(i.currency, 4), amountOrig: num(i.amountOrig), app: str(i.app, 40),
        refund: i.refund ? 1 : undefined,
      })),
    notifLog: rawNotifLog.filter(l => l && typeof l === 'object' && l.status !== 'blocked').slice(0, NOTIF_MAX)
      .map(l => ({
        id: str(l.id || uid(), 40), time: num(l.time), app: str(l.app, 40), pkg: str(l.pkg, 120), text: str(l.text, 400),
        status: str(l.status, 10), note: str(l.note, 80), txId: l.txId ? str(l.txId, 40) : undefined,
        memo: l.memo ? str(l.memo, 60) : undefined, autoCat: l.autoCat ? str(l.autoCat, 40) : undefined, tkey: l.tkey ? str(l.tkey, 80) : undefined,
        pair: l.pair ? str(l.pair, 40) : undefined, hold: l.hold ? 1 : undefined,
        src: l.src && typeof l.src === 'object' ? { title: str(l.src.title, 200), text: str(l.src.text, 400) } : undefined,
      })),
    categories: { expense: seedCats(cats('expense'), num(ds.catSeed)), income: cats('income') },
    methods: Array.isArray(d.methods) ? d.methods.map(m => String(m).slice(0, 20)).filter(Boolean) : base.methods,
    tags: Array.isArray(d.tags) ? [...new Set(d.tags.map(cleanTag).filter(Boolean))].slice(0, TAGS_MAX) : base.tags,
    tx: (Array.isArray(d.tx) ? d.tx : [])
      .filter(t => t && validType(t.type) && num(t.amount) > 0 && /^\d{4}-\d{2}-\d{2}$/.test(t.date))
      .map(t => ({
        id: String(t.id || uid()), type: t.type, amount: num(t.amount), cat: String(t.cat || ''),
        date: t.date, memo: String(t.memo || '').slice(0, 60), method: String(t.method || ''),
        detail: t.detail ? String(t.detail).slice(0, DETAIL_MAX) : undefined,
        rid: t.rid ? String(t.rid) : undefined, created: num(t.created),
        // 시간이 없던 예전 기록은 그날 입력한 경우에만 입력 시각으로 채움
        time: validHM(t.time) ? t.time : num(t.created) && ymd(new Date(num(t.created))) === t.date ? hmOf(num(t.created)) : '',
        auto: t.auto ? 1 : undefined, orig: t.orig ? String(t.orig).slice(0, 30) : undefined,
        refund: t.refund ? 1 : undefined,
        excl: t.type === 'expense' ? exclOf(t) : undefined,
        ...origFields(t),
      })),
    recurring: (Array.isArray(d.recurring) ? d.recurring : [])
      .filter(r => r && validType(r.type) && num(r.amount) > 0 && /^\d{4}-\d{2}$/.test(r.last))
      .map(r => ({
        id: String(r.id || uid()), type: r.type, amount: num(r.amount), cat: String(r.cat || ''),
        memo: String(r.memo || ''), method: String(r.method || ''),
        detail: r.detail ? String(r.detail).slice(0, DETAIL_MAX) : undefined,
        day:Math.min(31, Math.max(1, Math.round(num(r.day)) || 1)), last: r.last,
        time: validHM(r.time) ? r.time : '',
        excl: exclOf(r),
        ...origFields(r),
      })),
  };
  for (const step of CAT_STEPS) if (step.seed > num(ds.catSeed)) step.run(out);
  return out;
}
function load() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch (e) {
    console.warn('load failed', e);
  }
  return defaultState();
}
function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(S));
    return true;
  } catch (e) {
    toast('저장하지 못했어요. 저장 공간을 확인해 주세요.');
    return false;
  }
}
let S = load();

const UI = {
  tab: 'home',
  month: ymOf(todayStr()),
  selDay: todayStr(),
  searchOpen: false,
  query: '',
  searchExcl: false, // 검색에서 '합계 제외' 내역만 보기
};

function commit() {
  save();
  render();
  for (const s of sheets) if (s.live) s.refresh();
}
const catOf = t => S.categories[t.type].find(c => c.id === t.cat) || { id: t.cat, name: '미분류', icon: '❔' };
/** 지출만 기록하는 가계부: 예전에 넣은 수입 내역이 있어도 저장소(백업)에만 두고 화면·합계에서는 뺍니다. */
const expTx = () => S.tx.filter(t => t.type === 'expense');
const txOfMonth = ym => S.tx.filter(t => t.type === 'expense' && t.date.startsWith(ym));
/** 그 달의 하루 평균 지출 (이번 달은 오늘까지, 지난달은 전체 일수, 미래 달은 0) */
function dailyAvg(ym, total) {
  const now = todayStr();
  if (ym > ymOf(now)) return 0;
  const [y, m] = ym.split('-').map(Number);
  const days = ym === ymOf(now) ? Number(now.slice(8, 10)) : dim(y, m);
  return total / days;
}
/** 환불·결제취소(refund)는 지출에서 빠지는 금액 */
const signed = t => (t.refund ? -t.amount : t.amount);
/** '지출 합계에서 빼기'를 고른 내역은 목록에는 보이지만 합계·평균·달력·통계에서는 빠짐 */
const counted = t => !t.excl;
function sums(list) {
  let inc = 0, exp = 0, excl = 0;
  for (const t of list) {
    if (t.type === 'income') inc += t.amount;
    else if (counted(t)) exp += signed(t);
    else excl += signed(t);
  }
  return { inc, exp, net: inc - exp, excl };
}
/** 합계 표시: 환불이 더 많아 음수면 '+금액'(돌려받음)으로 */
const netMoney = v => (v < 0 ? `<span class="inc-ink">+${money(-v)}</span>` : money(v));
let persistAsked = false;
function requestPersist() {
  if (persistAsked) return;
  persistAsked = true;
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

/* 매월 반복 내역 자동 생성 */
function runRecurring() {
  const today = todayStr(), curYm = ymOf(today);
  let added = 0;
  for (const r of S.recurring) {
    if (r.type !== 'expense') continue; // 지출만 기록
    let m = addMonths(r.last, 1);
    while (m <= curYm) {
      const [y, mo] = m.split('-').map(Number);
      const date = `${m}-${pad(Math.min(r.day, dim(y, mo)))}`;
      if (date > today) break;
      const t = { id: uid(), type: r.type, amount: r.amount, cat: r.cat, date, time: r.time || '', memo: r.memo, method: r.method, rid: r.id, created: Date.now() };
      if (r.detail) t.detail = r.detail;
      if (r.excl) t.excl = 1;
      // 외화 고정지출(예: 원화 통신비)은 그때그때 환율로 환산, 환율이 없으면 등록 당시 금액
      if (r.ocur) {
        const conv = toBase(r.oamt, r.ocur);
        Object.assign(t, { ocur: r.ocur, oamt: r.oamt, orate: rateOf(r.ocur) || r.orate, amount: conv ?? r.amount });
      }
      S.tx.push(t);
      r.last = m;
      added++;
      m = addMonths(m, 1);
    }
  }
  if (added) save();
  return added;
}

/* ================= 화면 ================= */
function render() {
  applyTheme();
  renderTop();
  const v = $('#view');
  v.innerHTML =
    UI.tab === 'home' ? (UI.searchOpen ? viewSearch() : viewHome())
      : UI.tab === 'calendar' ? viewCalendar()
        : UI.tab === 'stats' ? viewStats()
          : viewSettings();
  $$('.tabbar [data-act="tab"]').forEach(b => b.classList.toggle('on', b.dataset.v === UI.tab));
  $('#fab').hidden = UI.tab === 'settings' || UI.searchOpen;
}

function renderTop() {
  const t = $('#topbar');
  if (UI.tab === 'settings') {
    t.classList.remove('has-month');
    t.classList.add('center');
    t.innerHTML = '<h1 class="title">설정</h1>';
    return;
  }
  t.classList.remove('center');
  if (UI.tab === 'home' && UI.searchOpen) {
    t.classList.remove('has-month');
    if (!$('#q')) {
      t.innerHTML = `<button class="icon-btn" data-act="searchClose" aria-label="검색 닫기">${ICON.back}</button>
        <input id="q" class="search-in" type="search" placeholder="메모·카테고리·금액 검색" autocomplete="off" enterkeyhint="search">`;
      const q = $('#q');
      q.value = UI.query;
      q.addEventListener('input', () => {
        UI.query = q.value;
        UI.searchMax = SEARCH_PAGE;
        $('#view').innerHTML = viewSearch();
      });
      q.addEventListener('keydown', e => { if (e.key === 'Enter') q.blur(); });
    }
    return;
  }
  const thisMonth = ymOf(todayStr());
  t.classList.add('has-month');
  t.innerHTML = `
    <span class="top-side">${UI.month !== thisMonth ? '<button class="pill" data-act="thisMonth">이번 달</button>' : ''}</span>
    <span class="month-nav">
      <button class="icon-btn" data-act="prev" aria-label="이전 달">${ICON.left}</button>
      <button class="month-title" data-act="monthpick">${monthLabel(UI.month)}</button>
      <button class="icon-btn" data-act="next" aria-label="다음 달">${ICON.right}</button>
    </span>
    <span class="top-side end">${UI.tab === 'home' ? `<button class="icon-btn" data-act="search" aria-label="검색">${ICON.search}</button>` : ''}</span>`;
}

/* ---------- 내역(홈) ---------- */
function viewHome() {
  const list = txOfMonth(UI.month);
  const s = sums(list);
  let html = summaryCard(s, list);
  if (S.inbox.length) {
    html += `<button class="card nudge inbox-nudge" data-act="inbox"><span>🔔</span>
      <span class="grow">확인이 필요한 결제 알림 <b>${S.inbox.length}건</b></span>${ICON.chev}</button>`;
  }
  html += backupNudge();
  if (!list.length) {
    return html + `<div class="empty"><div class="empty-ico">📝</div>
      <div>${monthLabel(UI.month)}에 기록된 내역이 없어요</div>
      <button class="btn primary" data-act="add">${ICON.plus} 내역 기록하기</button></div>`;
  }
  return html + txGroups(list);
}

/** 합계에서 빼는 카테고리 이름들 (예: '회비') */
function summaryCard(s, list) {
  const count = list.length;
  const avg = dailyAvg(UI.month, s.exp);
  return `<section class="card summary">
    <div class="sum-label">${Number(UI.month.slice(5))}월 지출</div>
    <div class="sum-big">${moneyHtml(s.exp)}</div>
    <div class="sum-row"><span>${count}건</span>${avg > 0 ? `<span>하루 평균<b>${money(avg)}</b></span>` : ''}</div>
    ${s.excl ? `<div class="sum-excl">합계에서 뺀 내역 ${list.filter(t => !counted(t)).length}건 ${netMoney(s.excl)}</div>` : ''}
  </section>`;
}

function backupNudge() {
  const last = S.settings.lastBackup;
  if (S.tx.length < 15 || (last && Date.now() - last < 30 * 864e5)) return '';
  return `<div class="card nudge"><span>💾</span><span class="grow">${last ? '마지막 백업 후 30일이 지났어요' : '아직 백업한 적이 없어요'}</span>
    <button class="btn primary" data-act="backupShare">백업</button></div>`;
}

/** excl: 합계 제외 내역만 모은 목록이라 날짜 옆에도 그 금액을 표시 */
function txGroups(list, { withYear = false, excl = false } = {}) {
  const groups = new Map();
  for (const t of [...list].sort(sortTx)) {
    if (!groups.has(t.date)) groups.set(t.date, []);
    groups.get(t.date).push(t);
  }
  const today = todayStr();
  let html = '';
  for (const [date, items] of groups) {
    const d = parseYmd(date);
    const s = sums(items);
    const label = (withYear ? `${d.getFullYear()}년 ${d.getMonth() + 1}월 ` : '') + `${d.getDate()}일 ${WD[d.getDay()]}요일` + (date === today ? ' · 오늘' : '');
    html += `<section><header class="day-head"><span>${label}</span><span class="day-sum">${netMoney(excl ? s.excl : s.exp)}</span></header>
      <ul class="tx-list card">${items.map(t => `<li>${txRow(t)}</li>`).join('')}</ul></section>`;
  }
  return html;
}

/** 날짜로 묶이지 않은 목록(통계 세부항목)용: 12/28 (월) */
const mdw = date => { const d = parseYmd(date); return `${d.getMonth() + 1}/${d.getDate()} (${WD[d.getDay()]})`; };
/** 내역 한 줄. date: 날짜도 표시, cat: 카테고리 이름 표시 (한 카테고리만 모은 목록에서는 뺌) */
function txRow(t, { date = false, cat = true } = {}) {
  const c = catOf(t);
  // 결제수단은 목록에 표시하지 않음 (내역을 누르면 편집 화면에서 볼 수 있음)
  const when = [date ? mdw(t.date) : '', t.time || ''].filter(Boolean).join(' ');
  const sub = [when, cat && t.memo ? c.name : ''].filter(Boolean).join(' · ');
  const pills = [
    t.refund ? '<span class="tx-pill ref">환불</span>' : '',
    t.rid ? '<span class="tx-pill">반복</span>' : '',
    t.excl ? '<span class="tx-pill">합계 제외</span>' : '',
  ].join('');
  const orig = origLabel(t);
  return `<button class="tx" data-act="edit" data-id="${esc(t.id)}">
    <span class="tx-icon" style="${catStyle(c.id)}">${esc(c.icon)}${t.auto ? `<span class="tx-auto-dot" aria-label="자동 기록">${ICON.bell}</span>` : ''}</span>
    <span class="tx-main"><span class="tx-title">${esc(t.memo || c.name)}</span>${sub || pills ? `<span class="tx-sub-row">${sub ? `<span class="tx-sub">${esc(sub)}</span>` : ''}${pills}</span>` : ''}${t.detail ? `<span class="tx-detail">${detailHtml(t.detail)}</span>` : ''}</span>
    <span class="tx-amt-col">${t.refund ? `<span class="tx-amt inc-ink${t.excl ? ' excl' : ''}">+${moneyHtml(t.amount)}</span>` : `<span class="tx-amt${t.excl ? ' excl' : ''}">${moneyHtml(t.amount)}</span>`}${orig ? `<span class="tx-orig">${esc(orig)}</span>` : ''}</span>
  </button>`;
}

/** 검색 결과는 최근 것부터 이만큼씩 그림 (내역이 수천 건이면 한꺼번에 그리기 느림) */
const SEARCH_PAGE = 150;
function viewSearch() {
  const q = UI.query.trim().toLowerCase(), only = UI.searchExcl;
  const filter = `<div class="filter-row"><button class="chip${only ? ' on' : ''}" data-act="searchExcl" aria-pressed="${only}">합계 제외</button></div>`;
  if (!q && !only) return filter + '<p class="empty-sm">메모, 상세·#태그, 카테고리, 결제수단, 금액으로<br>전체 기간의 내역을 찾아요.</p>';
  const res = expTx().filter(t => {
    if (only && counted(t)) return false;
    if (!q) return true;
    const c = catOf(t);
    return [t.memo, t.detail, c.name, t.method, String(t.amount)].some(x => x && String(x).toLowerCase().includes(q));
  });
  if (!res.length) return `${filter}<p class="empty-sm">${q ? `${only ? '합계 제외 내역 중에 ' : ''}‘${esc(UI.query.trim())}’ 검색 결과가 없어요` : '합계에서 뺀 내역이 없어요'}</p>`;
  const s = sums(res);
  // 하루 합계가 잘리지 않게 날짜 단위로 끊음
  const sorted = [...res].sort(sortTx), last = sorted[Math.min(UI.searchMax || SEARCH_PAGE, sorted.length) - 1].date;
  const shown = sorted.filter(t => t.date >= last);
  const total = only ? `합계 제외 <b>${netMoney(s.excl)}</b>` : `합계 <b>${netMoney(s.exp)}</b>${s.excl ? ` <small class="muted">(합계 제외 ${netMoney(s.excl)})</small>` : ''}`;
  return `${filter}<section class="card search-sum"><span>${res.length.toLocaleString('ko-KR')}건</span><span>${total}</span></section>` +
    txGroups(shown, { withYear: true, excl: only }) +
    (shown.length < res.length ? `<button class="btn block" data-act="searchMore">이전 내역 더 보기 (${(res.length - shown.length).toLocaleString('ko-KR')}건)</button>` : '');
}

/* ---------- 달력 ---------- */
function viewCalendar() {
  const [y, m] = UI.month.split('-').map(Number);
  const first = new Date(y, m - 1, 1).getDay();
  const n = dim(y, m);
  const monthTx = txOfMonth(UI.month);
  const byDay = {};
  const anyDay = new Set();
  for (const t of monthTx) {
    anyDay.add(t.date);
    if (counted(t)) byDay[t.date] = (byDay[t.date] || 0) + signed(t);
  }
  // 히트맵 기준: 월세 같은 큰 지출 한 건에 나머지가 묻히지 않게 양수 일별 지출의 중앙값 기준 4단계
  const posVals = Object.values(byDay).filter(v => v > 0).sort((a, b) => a - b);
  const med = posVals.length ? posVals[Math.floor(posVals.length * 0.5)] : 0;
  const hmLevel = v => (!(v > 0) || !med ? '' : v <= med * 0.6 ? 'hm-1' : v <= med * 1.6 ? 'hm-2' : v <= med * 3.5 ? 'hm-3' : 'hm-4');
  // 무지출 데이: 첫 기록일 이후의 지난 날짜 중 지출이 없는 날에만 초록 점 표시
  const allDates = expTx().map(t => t.date).sort();
  const firstRecDate = allDates[0] || '';
  const today = todayStr();
  if (ymOf(UI.selDay) !== UI.month) UI.selDay = UI.month === ymOf(today) ? today : `${UI.month}-01`;
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<div></div>';
  for (let d = 1; d <= n; d++) {
    const key = `${UI.month}-${pad(d)}`;
    const v = byDay[key];
    const wd = (first + d - 1) % 7;
    const zeroDay = firstRecDate && key >= firstRecDate && key < today && !anyDay.has(key);
    const cls = [key === UI.selDay && 'sel', key === today && 'today', hmLevel(v), wd === 0 && 'sun', wd === 6 && 'sat'].filter(Boolean).join(' ');
    cells += `<button class="cal-cell ${cls}" data-act="day" data-v="${key}" aria-label="${m}월 ${d}일">
      <span class="cal-d">${d}</span>
      ${v > 0 ? `<span class="cal-exp">${compact(v)}</span>` : v < 0 ? `<span class="cal-inc">+${compact(-v)}</span>` : zeroDay ? '<span class="cal-zero" aria-label="무지출"></span>' : ''}
    </button>`;
  }
  const s = sums(monthTx);
  const sd = parseYmd(UI.selDay);
  const dayList = expTx().filter(t => t.date === UI.selDay).sort(sortTx);
  const ds = sums(dayList);
  const avg = dailyAvg(UI.month, s.exp);
  return `<section class="card cal-sum">
      <div>지출<b>${money(s.exp)}</b></div><div>하루 평균<b>${avg > 0 ? money(avg) : '—'}</b></div><div>기록<b>${monthTx.length}건</b></div>
    </section>
    <section class="card cal no-swipe-y">
      <div class="cal-wd">${WD.map((w, i) => `<span class="${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${w}</span>`).join('')}</div>
      <div class="cal-grid">${cells}</div>
      <div class="cal-legend">
        <span class="cal-legend-item"><span class="cal-zero" style="margin:0"></span>무지출</span>
        <span class="cal-legend-item"><span class="cal-legend-swatches"><i class="s1"></i><i class="s2"></i><i class="s3"></i><i class="s4"></i></span>적음 → 많음</span>
      </div>
    </section>
    <header class="day-head"><span>${sd.getMonth() + 1}월 ${sd.getDate()}일 ${WD[sd.getDay()]}요일${UI.selDay === today ? ' · 오늘' : ''}</span>
      <span class="day-sum">${dayList.length ? netMoney(ds.exp) : ''}</span></header>
    ${dayList.length
      ? `<ul class="tx-list card">${dayList.map(t => `<li>${txRow(t)}</li>`).join('')}</ul>`
      : '<p class="empty-sm">이 날의 내역이 없어요 · + 버튼으로 추가</p>'}`;
}

/* ---------- 통계 ---------- */
function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

function trendChart(months, vals) {
  const W = 340, H = 170, top = 24, bottom = 26, padX = 4, gutter = 38;
  const ch = H - top - bottom;
  const max = niceMax(Math.max(...vals));
  const plotR = W - gutter;
  const slot = (plotR - padX) / months.length;
  const bw = Math.min(30, slot * 0.55);
  const base = top + ch;
  let g = '';
  for (const f of [0.5, 1]) {
    const yy = top + ch * (1 - f);
    g += `<line class="grid" x1="${padX}" x2="${plotR}" y1="${yy}" y2="${yy}"/>`;
    g += `<text class="tick" x="${W - 2}" y="${yy + 3.5}" text-anchor="end">${compact(max * f)}</text>`;
  }
  g += `<line class="axis" x1="${padX}" x2="${plotR}" y1="${base}" y2="${base}"/>`;
  months.forEach((m, i) => {
    const v = vals[i];
    const sel = m === UI.month;
    const cx = padX + slot * i + slot / 2;
    const x = cx - bw / 2;
    const h = v > 0 ? Math.max(2, (v / max) * ch) : 0;
    if (h) {
      const r = Math.min(7, h, bw / 2);
      const y = base - h;
      g += `<path class="mk ${sel ? '' : 'dim'}" d="M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${base}Z"/>`;
    }
    if (sel) g += `<text class="vlabel" x="${cx}" y="${base - h - 6}" text-anchor="middle">${compact(v)}</text>`;
    g += `<text class="mlabel ${sel ? 'on' : ''}" x="${cx}" y="${H - 8}" text-anchor="middle">${Number(m.slice(5))}월</text>`;
    g += `<rect class="hit" data-act="month" data-v="${m}" x="${padX + slot * i}" y="0" width="${slot}" height="${H}"><title>${monthLabel(m)} ${money(v)}</title></rect>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="최근 6개월 추이">${g}</svg>`;
}

function viewStats() {
  const type = 'expense';
  const months = Array.from({ length: 6 }, (_, i) => addMonths(UI.month, i - 5));
  const vals = months.map(m => sums(txOfMonth(m)).exp);
  const curV = vals[5], prevV = vals[4];
  let delta = '';
  if (prevV > 0) {
    const d = (curV - prevV) / prevV;
    if (Math.abs(d) < 0.005) delta = '<span class="delta">전월과 같음</span>';
    else {
      const up = d > 0;
      delta = `<span class="delta ${up ? 'bad' : 'good'}">${up ? '▲' : '▼'} ${Math.round(Math.abs(d) * 100)}%</span><span>전월 대비</span>`;
    }
  }
  const prevVals = vals.slice(0, 5).filter(v => v > 0);
  const avg = prevVals.length ? prevVals.reduce((a, b) => a + b, 0) / prevVals.length : 0;

  const list = txOfMonth(UI.month);
  const byCat = new Map();
  // 합계에서 뺀 내역은 카테고리 비중에 넣지 않고 맨 아래에 한 줄로
  const exclList = list.filter(t => !counted(t));
  for (const t of list) if (counted(t)) byCat.set(t.cat, (byCat.get(t.cat) || 0) + signed(t));
  const rows = [...byCat].sort((a, b) => b[1] - a[1]);
  const maxV = Math.max(1e-9, ...rows.map(r => r[1]));

  const catRows = rows.map(([id, v]) => {
    const c = catOf({ type, cat: id });
    const pct = curV > 0 && v > 0 ? Math.round((v / curV) * 100) : 0;
    return `<button class="cat-row" data-act="catdetail" data-id="${esc(id)}" style="${catStyle(id)}">
      <span class="tx-icon" style="${catStyle(id)}">${esc(c.icon)}</span>
      <span class="cat-main">
        <span class="cat-line"><span class="nm">${esc(c.name)}</span><span class="pct">${v >= 0.005 ? `${pct}%` : v > -0.005 ? '전액 취소' : '환불'}</span><b>${netMoneyHtml(v)}</b></span>
        <span class="bar thin"><i style="width:${(Math.max(0, v / maxV) * 100).toFixed(1)}%"></i></span>
      </span></button>`;
  }).join('') + (exclList.length ? `<button class="cat-row excl" data-act="excldetail">
      <span class="tx-icon">➖</span>
      <span class="cat-main"><span class="cat-line"><span class="nm">합계에서 뺀 내역</span><span class="pct">${exclList.length}건</span><b>${netMoneyHtml(sums(exclList).excl)}</b></span></span></button>` : '');

  return `<div class="stats" data-type="${type}">
    <section class="card stat-head">
      <div class="sum-label">${Number(UI.month.slice(5))}월 지출</div>
      <div class="sum-big">${moneyHtml(curV)}</div>
      <div class="stat-meta">${delta}${avg ? `<span>· 이전 ${prevVals.length}개월 평균 ${money(avg)}</span>` : ''}</div>
      ${trendChart(months, vals)}
    </section>
    <section class="card cat-card">
      <h3 class="card-title">카테고리별 지출</h3>
      ${catRows || `<p class="empty-sm">${monthLabel(UI.month)} 지출 내역이 없어요</p>`}
    </section>
  </div>`;
}

/* ---------- 설정 ---------- */
let deferredInstall = null;
const isStandalone = () => matchMedia('(display-mode: standalone)').matches;
function setRow(act, icon, label, value = '', tint = '') {
  return `<button class="row" data-act="${act}"><span class="row-icon"${tint ? ` style="${catStyle(tint)}"` : ''}>${icon}</span><span class="grow">${label}</span>
    <span class="row-val">${esc(value)}</span>${ICON.chev}</button>`;
}
function fmtDateTime(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function viewSettings() {
  const c = cur();
  const themes = [['system', '자동'], ['light', '라이트'], ['dark', '다크']];
  let install = '';
  let notif;
  if (NATIVE) {
    const perm = nativeCall('listenerEnabled', false);
    // 권한은 있어도 폰이 메모리 부족 등으로 알림 연결을 끊는 경우가 있음 (앱 본체 v1.5 이상에서 확인 가능)
    const live = perm ? nativeCall('listenerConnected', null) : null;
    notif = `<section><h3 class="sec-title">결제 알림 자동 기록</h3><div class="card list">
      <div class="row"><span class="row-icon" style="${catStyle('housing')}">🔔</span><span class="grow">알림으로 자동 기록</span>
        <button class="switch ${S.settings.autoNotif ? 'on' : ''}" data-act="autoNotif" role="switch" aria-checked="${S.settings.autoNotif}" aria-label="알림으로 자동 기록"><i></i></button></div>
      <div class="row"><span class="row-icon" style="${catStyle('cafe')}">🧹</span><span class="grow">임시 거래 지우기<br><small class="muted">결제 후 1시간 안에 전액 취소되면 둘 다 기록하지 않음</small></span>
        <button class="switch ${S.settings.tempDelete ? 'on' : ''}" data-act="tempDelete" role="switch" aria-checked="${S.settings.tempDelete}" aria-label="임시 거래 지우기"><i></i></button></div>
      ${!perm ? setRow('notifPerm', '⚠️', '<b>알림 접근 권한 허용하기</b>', '필요', 'gift')
        : live === false ? setRow('notifFix', '⚠️', '<b>알림 연결이 끊겼어요</b>', '다시 연결', 'gift')
        : setRow('notifPerm', '✅', '알림 접근 권한', live ? '허용됨 · 연결됨' : '허용됨', 'health')}
      ${setRow('inbox', '📥', '확인 필요한 알림', `${S.inbox.length}건`, 'food')}
      ${setRow('notifLog', '📜', '인식 기록', `${S.notifLog.length}건`, 'living')}
      ${setRow('notifTest', '🧪', '알림 문구 테스트', '', 'beauty')}
      ${hasOta() ? setRow('appUpdate', '⬆️', '앱 업데이트', otaLabel(), 'edu') : setRow('appUpdate', '⬆️', '앱 업데이트 방법', `v${APP_VERSION}`, 'edu')}
    </div><p class="hint">은행·카드·결제 앱의 알림과 문자에서 금액·가맹점을 읽어 자동으로 기록해요. 카테고리는 같은 가맹점의 이전 기록을 따라가요. 알림 내용은 이 폰 밖으로 나가지 않아요.</p></section>`;
  } else {
    notif = `<section><h3 class="sec-title">결제 알림 자동 기록</h3><div class="card list">
      ${setRow('appUpdate', '📲', '안드로이드 앱 설치 방법', '', 'edu')}
      ${setRow('notifTest', '🧪', '알림 문구 테스트', '', 'beauty')}
    </div><p class="hint">웹앱은 다른 앱의 알림을 읽을 수 없어서 이 기능은 안드로이드 앱에서만 동작해요. 싱가포르에서는 PC에 USB로 연결해 설치해야 해요. 설치한 뒤 여기서 <b>백업 파일 저장</b> → 앱에서 <b>백업에서 복원</b>으로 기록을 옮기세요.</p></section>`;
  }
  if (!isStandalone() && !NATIVE) {
    install = deferredInstall
      ? `<section><h3 class="sec-title">앱 설치</h3><div class="card list">${setRow('install', '📲', '홈 화면에 앱 설치', '', 'edu')}</div></section>`
      : `<section><h3 class="sec-title">앱 설치</h3><p class="hint">Chrome 메뉴(⋮) → <b>홈 화면에 추가</b> 또는 <b>앱 설치</b>를 누르면 일반 앱처럼 전체 화면·오프라인으로 사용할 수 있어요.</p></section>`;
  }
  return `
  <section><h3 class="sec-title">기본 설정</h3><div class="card list">
    ${setRow('currency', '💰', '기본 통화', `${S.settings.currency} (${c.sym.trim()})`, 'food')}
    ${setRow('rates', '💱', '환율', S.settings.ratesBase === S.settings.currency && S.settings.ratesAt ? `자동 · ${fmtTime(S.settings.ratesAt)}` : '받는 중', 'transport')}
    <div class="row"><span class="row-icon" style="${catStyle('housing')}">🌓</span><span class="grow">화면 테마</span>
      <div class="seg sm">${themes.map(([v, l]) => `<button data-act="theme" data-v="${v}" class="${S.settings.theme === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  </div></section>
  <section><h3 class="sec-title">항목 관리</h3><div class="card list">
    ${setRow('cats', '🗂️', '카테고리', `${S.categories.expense.length}개`, 'cafe')}
    ${setRow('methods', '💳', '결제수단', `${S.methods.length}개`, 'edu')}
    ${setRow('tags', '🏷️', '태그', `${S.tags.length}개`, 'shopping')}
    ${setRow('recurring', '🔁', '매월 반복 내역', `${S.recurring.length}개`, 'living')}
  </div></section>
  ${notif}
  <section><h3 class="sec-title">데이터 백업</h3><div class="card list">
    ${setRow('backupShare', '📤', '백업 보내기', '드라이브·메일 등', 'transport')}
    ${setRow('backupSave', '💾', '백업 파일 저장', '다운로드', 'edu')}
    ${setRow('restore', '📥', '백업에서 복원', '', 'cafe')}
    ${setRow('importTx', '📂', '내역 가져오기', '다른 가계부에서', 'edu')}
    ${setRow('csv', '📊', 'CSV 내보내기', '엑셀용', 'health')}
    ${setRow('diag', '🩺', '분석용 로그 보내기', '앱 개선용', 'beauty')}
  </div>
  <p class="hint">모든 데이터는 이 휴대폰 안에만 저장돼요. 앱을 지우거나 Chrome 사이트 데이터를 삭제하면 함께 지워지니 가끔 백업해 두세요.<br>마지막 백업: ${S.settings.lastBackup ? fmtDateTime(S.settings.lastBackup) : '없음'}</p></section>
  ${install}
  <section><h3 class="sec-title">초기화</h3><div class="card list">${setRow('reset', '🗑️', '<span class="danger-ink">전체 데이터 삭제</span>')}</div>
  <p class="hint center">가계부 v${APP_VERSION} · 내역 ${S.tx.length.toLocaleString('ko-KR')}건</p></section>`;
}

/* ================= 테마 ================= */
function applyTheme() {
  const t = S.settings.theme;
  const root = document.documentElement;
  if (t === 'system') root.removeAttribute('data-theme');
  else root.dataset.theme = t;
  const cs = getComputedStyle(root);
  const bg = cs.getPropertyValue('--bg').trim();
  if (bg) $$('meta[name="theme-color"]').forEach(m => m.setAttribute('content', bg));
  if (bg && /^#[0-9a-f]{6}$/i.test(bg)) nativeCall('setBars', null, bg, cs.colorScheme === 'dark');
}
/** 네이티브 함수를 안전하게 호출 (웹앱이면 fallback) */
function nativeCall(name, fallback, ...args) {
  try {
    return NATIVE && typeof NATIVE[name] === 'function' ? NATIVE[name](...args) : fallback;
  } catch (e) {
    console.warn('native', name, e);
    return fallback;
  }
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

/* ================= 바텀시트 ================= */
const sheets = [];
function openSheet({ title, body, footer = '', mount, live = false, onClose }) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="backdrop"></div>
    <section class="sheet" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grab"></div>
      <header class="sheet-head"><h2>${esc(title)}</h2>
        <button class="icon-btn" data-sheet-close aria-label="닫기">${ICON.close}</button></header>
      <div class="sheet-body"></div>
      ${footer ? `<footer class="sheet-foot">${footer}</footer>` : ''}
    </section>`;
  const bodyEl = $('.sheet-body', wrap);
  const s = {
    el: wrap,
    live,
    onClose,
    refresh() {
      const top = bodyEl.scrollTop;
      bodyEl.innerHTML = typeof body === 'function' ? body() : body;
      bodyEl.scrollTop = top;
    },
  };
  s.refresh();
  $('#sheets').appendChild(wrap);
  sheets.push(s);
  history.pushState({ sheet: sheets.length, search: UI.searchOpen ? 1 : 0 }, '');
  document.body.classList.add('locked');
  $('.backdrop', wrap).addEventListener('click', () => closeSheet());
  $('[data-sheet-close]', wrap).addEventListener('click', () => closeSheet());
  if (mount) mount(wrap, s);
  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('open')));
  return s;
}
function closeSheet() {
  if (sheets.length) history.back();
}
window.addEventListener('popstate', e => {
  const st = e.state || {};
  const depth = st.sheet || 0;
  while (sheets.length > depth) {
    const s = sheets.pop();
    s.el.classList.remove('open');
    setTimeout(() => s.el.remove(), 280);
    if (s.onClose) s.onClose();
  }
  if (!sheets.length) document.body.classList.remove('locked');
  if (!st.search && UI.searchOpen && !sheets.length) {
    UI.searchOpen = false;
    UI.query = '';
    UI.searchExcl = false;
    render();
  }
});

function confirmBox(msg, { ok = '확인', danger = false } = {}) {
  return new Promise(resolve => {
    let result = false;
    openSheet({
      title: '확인',
      body: `<p class="confirm-msg">${msg}</p>`,
      footer: `<button class="btn grow" data-c="0">취소</button><button class="btn ${danger ? 'danger-fill' : 'primary'} grow" data-c="1">${esc(ok)}</button>`,
      onClose: () => resolve(result), // 시트가 완전히 닫힌 뒤 결과 전달
      mount(w) {
        $('.sheet-foot', w).addEventListener('click', e => {
          const b = e.target.closest('[data-c]');
          if (!b) return;
          result = b.dataset.c === '1';
          closeSheet();
        });
      },
    });
  });
}

/* ---------- 토스트 ---------- */
let toastTimer;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button>${esc(action.label)}</button>` : ''}`;
  if (action) $('button', t).addEventListener('click', () => { t.classList.remove('show'); action.fn(); });
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), action ? 5000 : 2200);
}

/* ================= 내역 입력 ================= */
function defaultDate() {
  if (UI.tab === 'calendar') return UI.selDay;
  return todayStr();
}
const curAffix = () => {
  const c = cur();
  return c.suffix ? ['', `<span class="amount-cur">${c.sym}</span>`] : [`<span class="amount-cur">${c.sym}</span>`, ''];
};

/* ---------- 앞글자로 찾기: 한글은 입력 중인 마지막 글자도 맞춰 봄 (ㅅ·시·식 → 식당, 식 → 시가) ---------- */
const CHO_JAMO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const JUNG_MORE = { 8: [9, 10, 11], 13: [14, 15, 16], 18: [19] }; // ㅗ→ㅘㅙㅚ, ㅜ→ㅝㅞㅟ, ㅡ→ㅢ
const JONG_MORE = { 1: [3], 4: [5, 6], 8: [9, 10, 11, 12, 13, 14, 15], 17: [18] }; // 받침 ㄱ→ㄳ, ㄴ→ㄵㄶ, ㄹ→ㄺ…ㅀ, ㅂ→ㅄ
const JONG_CHO = { 1: 0, 2: 1, 4: 2, 7: 3, 8: 5, 16: 6, 17: 7, 19: 9, 20: 10, 21: 11, 22: 12, 23: 14, 24: 15, 25: 16, 26: 17, 27: 18 };
/** 한글 음절 → [초성, 중성, 종성] 번호 (음절이 아니면 null) */
const hangul = ch => {
  const n = ch ? ch.charCodeAt(0) - 0xac00 : -1;
  return n >= 0 && n < 11172 ? [Math.floor(n / 588), Math.floor((n % 588) / 28), n % 28] : null;
};
function startsLike(text, q) {
  text = text.toLowerCase();
  q = q.toLowerCase();
  if (text.startsWith(q)) return true;
  const i = q.length - 1, last = q[i];
  if (!text.startsWith(q.slice(0, i))) return false;
  const d = hangul(text[i]);
  if (/[ㄱ-ㆎ]/.test(last)) { // 자음·모음만 친 상태
    const ci = CHO_JAMO.indexOf(last);
    return ci < 0 || (!!d && d[0] === ci); // 모음(천지인 ㆍ 등)은 앞 글자까지만 비교
  }
  const c = hangul(last);
  if (!c || !d || c[0] !== d[0]) return false;
  if (!c[2]) return c[1] === d[1] || (JUNG_MORE[c[1]] || []).includes(d[1]);
  if (c[1] !== d[1]) return false;
  if ((JONG_MORE[c[2]] || []).includes(d[2])) return true;
  const e = hangul(text[i + 1]); // 받침이 다음 글자 첫소리가 될 수도 있음 (식 → 시가)
  return !d[2] && !!e && e[0] === JONG_CHO[c[2]];
}
/** 입력 칸 아래에 예전 값 목록. 비어 있으면 전부(최근 순), 글자를 치면 그 글자로 시작하는 것만 */
function mountSuggest(input, items) {
  const list = document.createElement('div');
  list.className = 'sugg';
  list.hidden = true;
  input.after(list);
  let shown = [], hideT = 0;
  const keepVisible = () => {
    const body = input.closest('.sheet-body');
    if (!body || list.hidden) return;
    const b = body.getBoundingClientRect(), l = list.getBoundingClientRect(), t = input.getBoundingClientRect();
    const over = l.bottom - b.bottom + 8;
    if (over > 0) body.scrollTop += Math.min(over, Math.max(0, t.top - b.top - 4));
  };
  const draw = () => {
    const q = input.value.trimStart(), cur = input.value.trim();
    shown = items.filter(m => m !== cur && startsLike(m, q)).slice(0, 30);
    list.hidden = !shown.length || document.activeElement !== input;
    if (list.hidden) return;
    list.innerHTML = shown.map((m, i) => `<button type="button" data-i="${i}">${esc(m)}</button>`).join('');
    list.scrollTop = 0;
    keepVisible();
  };
  const vv = window.visualViewport;
  input.addEventListener('focus', () => {
    clearTimeout(hideT);
    draw();
    vv && vv.addEventListener('resize', keepVisible); // 키보드가 올라오면 목록이 가려지지 않게
  });
  input.addEventListener('input', draw);
  input.addEventListener('blur', () => {
    vv && vv.removeEventListener('resize', keepVisible);
    hideT = setTimeout(() => { list.hidden = true; }, 150);
  });
  input.addEventListener('keydown', e => { if (e.key === 'Escape' && !list.hidden) { e.stopPropagation(); list.hidden = true; } });
  // 목록을 눌러도 입력 칸 포커스가 빠지지 않게 (누른 항목이 사라지지 않음)
  list.addEventListener('mousedown', e => e.preventDefault());
  list.addEventListener('click', e => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    input.value = shown[b.dataset.i];
    input.dispatchEvent(new Event('change', { bubbles: true }));
    list.hidden = true;
    input.blur();
  });
}

function openTxForm(tx, preset = {}) {
  const editing = !!tx;
  const base = S.settings.currency;
  const f = editing
    ? { ...tx, time: tx.time || '', cur: tx.ocur || base }
    : {
        type: 'expense', cat: preset.cat || null, date: preset.date || defaultDate(), time: preset.time || nowHM(),
        memo: preset.memo || '', detail: '', method: S.methods[0] || '', cur: CUR[preset.cur] ? preset.cur : base,
      };
  const amt0 = editing ? (tx.ocur ? tx.oamt : tx.amount) : preset.amount || 0;
  // 기본 통화 먼저, 그다음 최근에 쓴 외화, 나머지
  const recent = [...new Set(expTx().sort(sortTx).map(t => t.ocur).filter(k => CUR[k]))];
  const curList = [...new Set([base, ...recent, ...Object.keys(CUR)])];
  // 예전 메모 (최근 순). 글자를 치면 앞글자로 걸러서 보여 주므로 넉넉히
  const memos = [...new Set(expTx().sort((a, b) => (b.created || 0) - (a.created || 0)).map(t => (t.memo || '').trim()).filter(Boolean))].slice(0, 300);
  const body = `
    <div class="amount-box" id="f-amt-box"><span class="amount-cur" id="f-pre"></span><input id="f-amt" inputmode="decimal" enterkeyhint="done" placeholder="0" autocomplete="off" aria-label="금액" value="${amountToInput(amt0, curOf(f.cur).dec)}"><span class="amount-cur" id="f-suf"></span>
      <span class="cur-pill"><b id="f-cur-code"></b> ▾<select id="f-cur" aria-label="통화">${curList
        .map(k => `<option value="${k}" ${k === f.cur ? 'selected' : ''}>${k} · ${esc(CUR[k].name)}${k === base ? ' (기본)' : ''}</option>`).join('')}</select></span></div>
    <div class="conv" id="f-conv" hidden></div>
    <div class="f-label">메모</div>
    <div class="sugg-wrap"><input id="f-memo" class="input" maxlength="60" value="${esc(f.memo)}" enterkeyhint="done" autocomplete="off"></div>
    <div class="f-label">상세 <small>(선택)</small></div>
    <div class="chips tags" id="f-tags"></div>
    <textarea id="f-detail" class="input area detail" maxlength="${DETAIL_MAX}" rows="2" autocomplete="off">${esc(f.detail || '')}</textarea>
    <div class="f-label">날짜·시간</div>
    <div class="date-row"><input type="date" id="f-date" class="input" value="${f.date}" aria-label="날짜">
      <input type="time" id="f-time" class="input time" value="${f.time}" aria-label="시간"></div>
    <div class="chips quick"><button class="chip sm" data-q="now">지금</button><button class="chip sm" data-q="-1">어제</button></div>
    <div class="f-label">카테고리</div>
    <div class="cat-grid" id="f-cats"></div>
    <div id="f-mwrap"><div class="f-label">결제수단</div><div class="chips" id="f-methods"></div></div>
    ${preset.note ? `<p class="note">${preset.note}</p>` : ''}
    <div class="f-label">추가 옵션</div>
    <div class="chips opt-chips">
      <label class="opt-chip"><input type="checkbox" id="f-refund" ${(editing ? tx.refund : preset.refund) ? 'checked' : ''}><span>↩ 환불·취소</span></label>
      <label class="opt-chip"><input type="checkbox" id="f-excl" ${(editing ? tx.excl : preset.excl) ? 'checked' : ''}><span>합계 제외</span></label>
      ${editing ? '' : `<label class="opt-chip"><input type="checkbox" id="f-rec" ${preset.rec ? 'checked' : ''}><span>🔁 매월 반복</span></label>`}
    </div>
    <p class="opt-hint" id="f-opt-hint" hidden></p>
    ${editing
      ? (tx.rid ? '<p class="note">🔁 매월 반복으로 자동 기록된 내역이에요. 여기서 고치면 이 내역만 바뀝니다.</p>' : '') +
        (tx.auto ? `<p class="note">🔔 결제 알림에서 자동 기록된 내역이에요${origLabel(tx) ? ` (원래 금액 ${esc(origLabel(tx))})` : ''}. 카테고리를 바꾸면 다음부터 같은 가맹점은 그 카테고리로 기록돼요.</p>` : '')
      : ''}`;

  let onRates = null;
  openSheet({
    title: editing ? '내역 수정' : '내역 추가',
    body,
    footer: `${editing ? '<button class="btn ghost danger-ink" data-f="del">삭제</button>' : ''}<button class="btn primary grow" data-f="save">저장</button>`,
    onClose: () => onRates && window.removeEventListener('gagyebu:rates', onRates),
    mount(w) {
      const amt = $('#f-amt', w), cats = $('#f-cats', w), methods = $('#f-methods', w);
      const sel = $('#f-cur', w), conv = $('#f-conv', w);
      // 수정할 때 통화를 그대로 두면 처음 기록한 환율 유지 (금액이 환율 변동으로 바뀌지 않게)
      const rateFor = code => (editing && tx.ocur === code && tx.orate ? tx.orate : rateOf(code));
      const updConv = () => {
        if (f.cur === base) { conv.hidden = true; return; }
        conv.hidden = false;
        const r = rateFor(f.cur);
        const v = calcValue(amt.value, curOf(f.cur).dec);
        conv.innerHTML = r > 0
          ? `≈ <b>${money(v > 0 ? roundCur(v / r) : 0)}</b>로 기록 · ${esc(rateText(f.cur, r))}`
          : `⚠ ${esc(f.cur)} 환율을 아직 받지 못했어요. 인터넷에 연결되면 자동으로 받아와요.`;
      };
      const drawCur = () => {
        const c = curOf(f.cur);
        $('#f-pre', w).textContent = c.suffix ? '' : c.sym;
        $('#f-suf', w).textContent = c.suffix ? c.sym : '';
        $('#f-cur-code', w).textContent = f.cur;
        updConv();
      };
      drawCur();
      const calc = mountCalc(amt, () => curOf(f.cur).dec, () => {
        $('#f-amt-box', w).classList.remove('err');
        updConv();
      });
      sel.addEventListener('change', () => {
        f.cur = sel.value;
        calc.refresh();
        drawCur();
        if (!(rateOf(f.cur) > 0)) updateRates({ force: true });
      });
      onRates = updConv;
      window.addEventListener('gagyebu:rates', onRates);
      $('#f-amt-box', w).addEventListener('click', e => { if (!e.target.closest('select, input')) amt.focus(); });
      cats.innerHTML = S.categories.expense
        .map(c => `<button type="button" class="cat-btn ${c.id === f.cat ? 'on' : ''}" data-c="${esc(c.id)}" style="${catStyle(c.id)}"><span>${esc(c.icon)}</span><small>${esc(c.name)}</small></button>`)
        .join('');
      const optHint = $('#f-opt-hint', w);
      const updOptHint = () => {
        const msgs = [];
        if ($('#f-refund', w).checked) msgs.push('환불·취소: 이번 달 지출 합계에서 차감돼요');
        if ($('#f-excl', w).checked) msgs.push('합계 제외: 월 지출·하루 평균·달력·통계에서 빠져요');
        const r = $('#f-rec', w);
        if (r && r.checked) msgs.push('매월 반복: 매달 같은 날짜에 자동으로 기록돼요');
        optHint.hidden = !msgs.length;
        optHint.innerHTML = msgs.join('<br>');
      };
      updOptHint();
      $$('.opt-chip input', w).forEach(cb => cb.addEventListener('change', updOptHint));
      $('#f-mwrap', w).hidden = !S.methods.length;
      const drawMethods = () => {
        methods.innerHTML = S.methods.map(m => `<button class="chip ${m === f.method ? 'on' : ''}" data-m="${esc(m)}">${esc(m)}</button>`).join('');
      };
      drawMethods();
      cats.addEventListener('click', e => {
        const b = e.target.closest('[data-c]');
        if (!b) return;
        f.cat = b.dataset.c;
        $$('.cat-btn', cats).forEach(x => x.classList.toggle('on', x === b));
        cats.classList.remove('err');
      });
      methods.addEventListener('click', e => {
        const b = e.target.closest('[data-m]');
        if (!b) return;
        f.method = f.method === b.dataset.m ? '' : b.dataset.m;
        drawMethods();
      });
      $$('[data-q]', w).forEach(b => b.addEventListener('click', () => {
        const d = new Date();
        if (b.dataset.q === 'now') $('#f-time', w).value = nowHM();
        else d.setDate(d.getDate() + Number(b.dataset.q));
        $('#f-date', w).value = ymd(d);
      }));
      $('#f-memo', w).addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } });
      mountSuggest($('#f-memo', w), memos);
      autoGrow($('#f-detail', w));
      mountTags($('#f-tags', w), $('#f-detail', w));
      if (!editing && !preset.amount) amt.focus({ preventScroll: true });

      $('.sheet-foot', w).addEventListener('click', e => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        if (b.dataset.f === 'del') {
          const i = S.tx.indexOf(tx);
          if (i >= 0) S.tx.splice(i, 1);
          commit();
          closeSheet();
          toast('삭제했어요', { label: '되돌리기', fn: () => { S.tx.push(tx); commit(); } });
          return;
        }
        calc.evaluate();
        const entered = calcValue(amt.value, curOf(f.cur).dec);
        if (!(entered > 0)) {
          const box = $('#f-amt-box', w);
          box.classList.remove('err');
          void box.offsetWidth;
          box.classList.add('err');
          box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
          toast(CALC_OP.test(amt.value) ? '계산식을 확인해 주세요' : '금액을 입력해 주세요');
          return;
        }
        if (!f.cat) {
          cats.classList.remove('err');
          void cats.offsetWidth;
          cats.classList.add('err');
          cats.scrollIntoView({ block: 'center', behavior: 'smooth' });
          toast('카테고리를 선택해 주세요');
          return;
        }
        // 외화로 입력했으면 기본 통화로 환산하고 원래 금액·환율을 함께 저장
        let amount = entered, orig = { ocur: undefined, oamt: undefined, orate: undefined };
        if (f.cur !== base) {
          const r = rateFor(f.cur);
          if (!(r > 0)) {
            toast(`${f.cur} 환율이 아직 없어요. 인터넷 연결 후 다시 저장해 주세요`);
            updateRates({ force: true });
            return;
          }
          amount = Math.max(roundCur(entered / r), 1 / 10 ** cur().dec);
          orig = { ocur: f.cur, oamt: entered, orate: r };
        }
        const date = /^\d{4}-\d{2}-\d{2}$/.test($('#f-date', w).value) ? $('#f-date', w).value : todayStr();
        const time = validHM($('#f-time', w).value) ? $('#f-time', w).value : '';
        const memo = $('#f-memo', w).value.trim();
        const detail = cleanDetail($('#f-detail', w).value) || undefined;
        learnTags(detail, editing ? tx.detail : '');
        const method = f.type === 'expense' ? f.method : '';
        const refund = $('#f-refund', w).checked ? 1 : 0;
        const excl = $('#f-excl', w).checked ? 1 : undefined;
        if (editing) {
          // 예전 방식의 원래 금액 문구는 금액·통화를 바꾸면 의미가 없어지므로 지움
          const keepOld = tx.orig && f.cur === base && amount === tx.amount;
          Object.assign(tx, { type: f.type, amount, cat: f.cat, date, time, memo, detail, method, refund: refund || undefined, excl, ...orig, orig: keepOld ? tx.orig : undefined });
        } else {
          const t = { id: uid(), type: f.type, amount, cat: f.cat, date, time, memo, method, created: Date.now() };
          if (detail) t.detail = detail;
          if (refund) t.refund = 1;
          if (excl) t.excl = 1;
          if (orig.ocur) Object.assign(t, orig);
          const rec = $('#f-rec', w);
          if (rec && rec.checked && !refund) {
            const r = { id: uid(), type: f.type, amount, cat: f.cat, memo, method, time, day: Number(date.slice(8, 10)), last: ymOf(date) };
            if (detail) r.detail = detail;
            if (excl) r.excl = 1;
            if (orig.ocur) Object.assign(r, orig);
            S.recurring.push(r);
            t.rid = r.id;
          }
          if (preset.inboxId) {
            t.auto = 1;
            S.inbox = S.inbox.filter(i => i.id !== preset.inboxId);
          }
          // 인식 기록에서 직접 기록: 알림 시각으로 남기고 인식 기록과 연결 (같은 알림이 확인 필요에 있으면 정리)
          const le = preset.logId && S.notifLog.find(l => l.id === preset.logId);
          if (le) {
            Object.assign(t, { auto: 1, created: le.time });
            Object.assign(le, { status: 'saved', txId: t.id, note: `${catOf(t).name} · ${refund ? `환불 +${money(amount)}` : money(amount)} (직접 기록)`.slice(0, 80) });
            S.inbox = S.inbox.filter(i => !(i.time === le.time && i.app === le.app));
          }
          S.tx.push(t);
          requestPersist();
        }
        if (sheets.length === 1) {
          UI.month = ymOf(date);
          if (UI.tab === 'calendar') UI.selDay = date;
        }
        commit();
        closeSheet();
        toast(editing ? '수정했어요' : '기록했어요');
      });
    },
  });
}

/* ================= 기타 시트 ================= */
function openMonthPicker() {
  let y = Number(UI.month.slice(0, 4));
  const has = new Set(S.tx.map(t => ymOf(t.date)));
  openSheet({
    title: '월 선택',
    body: '',
    mount(w) {
      const b = $('.sheet-body', w);
      const draw = () => {
        b.innerHTML = `<div class="yr"><button class="icon-btn" data-y="-1" aria-label="이전 해">${ICON.left}</button><b>${y}년</b>
          <button class="icon-btn" data-y="1" aria-label="다음 해">${ICON.right}</button></div>
          <div class="mgrid">${Array.from({ length: 12 }, (_, i) => {
            const k = `${y}-${pad(i + 1)}`;
            return `<button class="mcell ${k === UI.month ? 'on' : ''}" data-m="${k}">${i + 1}월${has.has(k) ? '<i></i>' : ''}</button>`;
          }).join('')}</div>`;
      };
      draw();
      b.addEventListener('click', e => {
        const yb = e.target.closest('[data-y]');
        if (yb) { y += Number(yb.dataset.y); draw(); return; }
        const mb = e.target.closest('[data-m]');
        if (mb) { UI.month = mb.dataset.m; render(); closeSheet(); }
      });
    },
  });
}

/** 그 달에 '지출 합계에서 빼기'를 고른 내역 */
function openExclDetail(month) {
  openSheet({
    title: `합계에서 뺀 내역 · ${Number(month.slice(5))}월`,
    live: true,
    body: () => {
      const list = txOfMonth(month).filter(t => !counted(t)).sort(sortTx);
      if (!list.length) return '<p class="empty-sm">합계에서 뺀 내역이 없어요</p>';
      return `<p class="detail-sum">${list.length}건 · <b>${netMoney(sums(list).excl)}</b> <small class="muted">(월 지출에 들어가지 않음)</small></p>
        <ul class="tx-list card-in">${list.map(t => `<li>${txRow(t, { date: true })}</li>`).join('')}</ul>
        <p class="hint">내역을 눌러 ‘합계 제외’를 끄면 다시 합계에 들어가요.</p>`;
    },
  });
}
function openCatDetail(type, catId, month) {
  const c = catOf({ type, cat: catId });
  openSheet({
    title: `${c.icon} ${c.name} · ${Number(month.slice(5))}월`,
    live: true,
    body: () => {
      const list = txOfMonth(month).filter(t => t.type === type && t.cat === catId).sort(sortTx);
      if (!list.length) return '<p class="empty-sm">내역이 없어요</p>';
      const s = sums(list);
      return `<p class="detail-sum">${list.length}건 · <b>${netMoney(s.exp)}</b>${s.excl ? ` <small class="muted">(합계에서 뺀 ${netMoney(s.excl)} 별도)</small>` : ''}</p>
        <ul class="tx-list card-in">${list.map(t => `<li>${txRow(t, { date: true, cat: false })}</li>`).join('')}</ul>`;
    },
  });
}

/**
 * 기본 통화를 바꾸면 모든 금액(내역·매월 반복)을 새 기본 통화로 환산합니다.
 * - 새 기본 통화로 입력했던 내역은 원래 금액 그대로 (예: 12,000원 → 12,000원)
 * - 나머지는 현재 환율로 환산하고 원래 통화·금액을 함께 보관 → 되돌리면 처음 금액으로 복원
 */
function convertBase(to) {
  const from = S.settings.currency;
  const r = rateOf(to); // 1 from = r to
  if (from === to || !(r > 0)) return false;
  const dec = curOf(to).dec;
  const conv = o => {
    if (o.ocur === to && o.oamt > 0) {
      o.amount = o.oamt;
      delete o.ocur;
      delete o.oamt;
      delete o.orate;
      return;
    }
    const a = Math.max(roundTo(o.amount * r, dec), 1 / 10 ** dec);
    if (o.ocur && o.oamt > 0) o.orate = o.oamt / a; // 1 새 기본통화 = orate 원래통화
    else Object.assign(o, { ocur: from, oamt: o.amount, orate: 1 / r });
    o.amount = a;
  };
  S.tx.forEach(conv);
  S.recurring.forEach(conv);
  // 지금 가진 환율을 새 기준으로 바꿔 두고, 곧 새로 받아옴
  const rates = {};
  for (const k of Object.keys(CUR)) {
    if (k === to) continue;
    const v = k === from ? 1 / r : S.settings.rates[k] / r;
    if (v > 0 && isFinite(v)) rates[k] = v;
  }
  Object.assign(S.settings, { currency: to, rates, ratesBase: to });
  return true;
}

function openCurrency() {
  openSheet({
    title: '기본 통화',
    body: `<div class="card-in list">${Object.entries(CUR).map(([k, c]) => `<button class="row" data-k="${k}"><span class="row-icon cur-sym">${c.sym}</span>
      <span class="grow">${c.name} <span class="muted">${k}</span></span>${S.settings.currency === k ? ICON.check : ''}</button>`).join('')}</div>
      <p class="hint">기본 통화는 합계·통계를 보여 주는 통화예요. 바꾸면 지금까지의 내역을 현재 환율로 환산하고 원래 금액도 함께 남겨요. 다시 원래 통화로 바꾸면 처음 금액으로 돌아와요.</p>`,
    mount(w) {
      $('.sheet-body', w).addEventListener('click', async e => {
        const b = e.target.closest('[data-k]');
        if (!b) return;
        const from = S.settings.currency, to = b.dataset.k;
        if (to === from) { closeSheet(); return; }
        if (S.tx.length || S.recurring.length) {
          if (!(rateOf(to) > 0)) {
            toast('환율을 받는 중이에요. 잠시 후 다시 시도해 주세요');
            updateRates({ force: true });
            return;
          }
          const ok = await confirmBox(
            `기본 통화를 <b>${esc(to)}</b>로 바꿀까요?<br><small>내역 ${S.tx.length}건${S.recurring.length ? ` · 매월 반복 ${S.recurring.length}건` : ''}을 ` +
              `현재 환율(${esc(rateText(to))})로 환산해요. 원래 금액은 함께 남고, 다시 ${esc(from)}로 바꾸면 처음 금액으로 돌아와요.</small>`,
            { ok: '바꾸기' });
          if (!ok) return;
          convertBase(to);
        } else {
          S.settings.currency = to;
        }
        commit();
        closeSheet();
        toast(`기본 통화를 ${to}로 바꿨어요`);
        updateRates({ force: true });
      });
    },
  });
}

function openCatManager() {
  const type = 'expense';
  const count = (tp, id) => S.tx.filter(t => t.type === tp && t.cat === id).length;
  openSheet({
    title: '카테고리 관리',
    live: true,
    body: () => `
      <div class="card-in list">${S.categories[type].map((c, i) => `<div class="row">
        <span class="row-icon">${esc(c.icon)}</span><span class="grow">${esc(c.name)} <span class="muted">· ${count(type, c.id)}건</span></span>
        <button class="icon-btn sm" data-x="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="위로">${ICON.up}</button>
        <button class="icon-btn sm" data-x="edit" data-i="${i}" aria-label="편집">${ICON.edit}</button></div>`).join('')}</div>
      <button class="btn block" data-x="add">${ICON.plus} 카테고리 추가</button>`,
    mount(w) {
      $('.sheet-body', w).addEventListener('click', e => {
        const b = e.target.closest('[data-x]');
        if (!b) return;
        const x = b.dataset.x, i = Number(b.dataset.i), arr = S.categories[type];
        if (x === 'up' && i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; commit(); }
        else if (x === 'edit') openCatEdit(type, arr[i]);
        else if (x === 'add') openCatEdit(type, null);
      });
    },
  });
}

function openCatEdit(type, cat) {
  const editing = !!cat;
  let icon = cat ? cat.icon : EMOJIS[0];
  openSheet({
    title: editing ? '카테고리 편집' : '카테고리 추가',
    body: `<div class="f-label">이름</div>
      <input id="c-name" class="input" maxlength="12" value="${esc(cat ? cat.name : '')}" placeholder="예: 반려동물" autocomplete="off">
      <div class="f-label">아이콘</div>
      <div class="emoji-grid" id="c-emoji">${(EMOJIS.includes(icon) ? EMOJIS : [icon, ...EMOJIS]).map(e => `<button class="${e === icon ? 'on' : ''}" data-e="${esc(e)}">${esc(e)}</button>`).join('')}</div>`,
    footer: `${editing ? '<button class="btn ghost danger-ink" data-f="del">삭제</button>' : ''}<button class="btn primary grow" data-f="save">저장</button>`,
    mount(w) {
      $('#c-emoji', w).addEventListener('click', e => {
        const b = e.target.closest('[data-e]');
        if (!b) return;
        icon = b.dataset.e;
        $$('#c-emoji button', w).forEach(x => x.classList.toggle('on', x === b));
      });
      $('.sheet-foot', w).addEventListener('click', async e => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        const arr = S.categories[type];
        if (b.dataset.f === 'save') {
          const name = $('#c-name', w).value.trim();
          if (!name) { toast('이름을 입력해 주세요'); return; }
          if (editing) Object.assign(cat, { name, icon });
          else arr.push({ id: uid(), name, icon });
          commit();
          closeSheet();
          return;
        }
        if (arr.length <= 1) { toast('카테고리는 최소 1개가 필요해요'); return; }
        const used = S.tx.filter(t => t.type === type && t.cat === cat.id);
        const fallback = arr.find(c => c.id !== cat.id && c.name === '기타') || arr.find(c => c.id !== cat.id);
        const ok = await confirmBox(
          `‘${esc(cat.name)}’ 카테고리를 삭제할까요?` + (used.length ? `<br><small>이 카테고리의 내역 ${used.length}건은 ‘${esc(fallback.name)}’(으)로 옮겨져요.</small>` : ''),
          { ok: '삭제', danger: true });
        if (!ok) return;
        used.forEach(t => { t.cat = fallback.id; });
        S.recurring.forEach(r => { if (r.type === type && r.cat === cat.id) r.cat = fallback.id; });
        arr.splice(arr.indexOf(cat), 1);
        commit();
        closeSheet();
      });
    },
  });
}

function openMethods() {
  openSheet({
    title: '결제수단 관리',
    live: true,
    body: () => `
      ${S.methods.length ? `<div class="card-in list">${S.methods.map((m, i) => `<div class="row"><span class="grow">${esc(m)}${i === 0 ? ' <span class="muted">· 기본값</span>' : ''}</span>
        <button class="icon-btn sm" data-x="up" data-i="${i}" ${i === 0 ? 'disabled' : ''} aria-label="위로">${ICON.up}</button>
        <button class="icon-btn sm" data-x="del" data-i="${i}" aria-label="삭제">${ICON.close}</button></div>`).join('')}</div>`
        : '<p class="empty-sm">결제수단이 없어요</p>'}
      <div class="add-row"><input id="m-new" class="input" maxlength="12" placeholder="예: PayNow, 체크카드" autocomplete="off" enterkeyhint="done">
        <button class="btn primary" data-x="add">추가</button></div>
      <p class="hint">맨 위 항목이 새 내역의 기본 결제수단이 돼요. 삭제해도 지난 내역은 그대로 남아요.</p>`,
    mount(w) {
      const add = () => {
        const inp = $('#m-new', w);
        const v = inp.value.trim();
        if (!v) return;
        if (S.methods.includes(v)) { toast('이미 있는 결제수단이에요'); return; }
        S.methods.push(v);
        commit();
        $('#m-new', w).focus();
      };
      const body = $('.sheet-body', w);
      body.addEventListener('click', e => {
        const b = e.target.closest('[data-x]');
        if (!b) return;
        const i = Number(b.dataset.i);
        if (b.dataset.x === 'add') add();
        else if (b.dataset.x === 'del') { S.methods.splice(i, 1); commit(); }
        else if (b.dataset.x === 'up' && i > 0) { [S.methods[i - 1], S.methods[i]] = [S.methods[i], S.methods[i - 1]]; commit(); }
      });
      body.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'm-new') { e.preventDefault(); add(); } });
    },
  });
}

function openTags() {
  openSheet({
    title: '태그 관리',
    live: true,
    body: () => `
      ${S.tags.length ? `<div class="card-in list">${S.tags.map((t, i) => `<div class="row tag-row" data-tag-key="${esc(t)}">
        <span class="drag-handle" aria-label="끌어서 순서 바꾸기">${ICON.grip}</span><span class="grow">#${esc(t)}</span>
        <button class="icon-btn sm" data-x="del" data-i="${i}" aria-label="삭제">${ICON.close}</button></div>`).join('')}</div>`
        : '<p class="empty-sm">태그가 없어요</p>'}
      <div class="add-row"><input id="t-new" class="input" maxlength="${TAG_MAX + 1}" placeholder="예: 업무, 정산필요" autocomplete="off" enterkeyhint="done">
        <button class="btn primary" data-x="add">추가</button></div>
      <p class="hint">내역 입력 화면의 상세 칸 위에 이 순서대로 보여요. 왼쪽 ≡를 잡고 끌거나, 입력 화면에서 태그를 길게 눌러 끌면 순서가 바뀌어요.
        누르면 상세에 #태그가 들어가고, 한 번 더 누르면 빠져요.
        상세에 #태그를 직접 써서 저장해도 여기에 자동으로 추가돼요. 띄어쓰기는 빼고 저장돼요.
        입력 화면에서 ‘✕ 삭제’를 누른 뒤 태그를 눌러도 지울 수 있어요. 태그를 지워도 지난 내역의 상세 글은 그대로예요.</p>`,
    mount(w) {
      const add = () => {
        const v = cleanTag($('#t-new', w).value);
        if (!v) return;
        if (S.tags.includes(v)) { toast('이미 있는 태그예요'); return; }
        if (!addTag(v)) return;
        commit();
        $('#t-new', w).focus();
      };
      const body = $('.sheet-body', w);
      body.addEventListener('click', e => {
        const b = e.target.closest('[data-x]');
        if (!b) return;
        const i = Number(b.dataset.i);
        if (b.dataset.x === 'add') add();
        else if (b.dataset.x === 'del') removeTag(S.tags[i], commit);
      });
      dragSort(body, {
        item: '.tag-row',
        handle: '.drag-handle',
        onDrop: els => {
          const order = els.map(el => el.dataset.tagKey);
          if (order.join('\n') === S.tags.join('\n')) return;
          S.tags = [...order, ...S.tags.filter(t => !order.includes(t))];
          commit();
        },
      });
      body.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 't-new') { e.preventDefault(); add(); } });
    },
  });
}

function openRecurring() {
  openSheet({
    title: '매월 반복 내역',
    live: true,
    body: () => {
      const addBtn = `<button class="btn block" data-x="add">${ICON.plus} 반복 내역 추가</button>`;
      const recs = S.recurring.filter(r => r.type === 'expense');
      if (!recs.length) {
        return `<p class="empty-sm">등록된 반복 내역이 없어요.<br>내역을 추가할 때 ‘매월 반복’을 체크하면<br>매달 같은 날 자동으로 기록돼요.</p>${addBtn}`;
      }
      let fe = 0;
      const rows = recs.sort((a, b) => a.day - b.day).map(r => {
        fe += r.amount;
        const c = catOf(r);
        return `<button class="tx" data-x="edit" data-id="${esc(r.id)}"><span class="tx-icon">${esc(c.icon)}</span>
          <span class="tx-main"><span class="tx-title">${esc(r.memo || c.name)}</span><span class="tx-sub">매월 ${r.day}일${r.time ? ' ' + r.time : ''} · ${esc(c.name)}${r.method ? ' · ' + esc(r.method) : ''}${r.ocur ? ' · ' + esc(fmtCur(r.oamt, r.ocur)) : ''}</span></span>
          <span class="tx-amt">${money(r.amount)}</span></button>`;
      }).join('');
      return `<div class="card-in">${rows}</div>
        <p class="hint">매월 고정 지출 합계 ${money(fe)}</p>${addBtn}`;
    },
    mount(w) {
      $('.sheet-body', w).addEventListener('click', e => {
        const b = e.target.closest('[data-x]');
        if (!b) return;
        if (b.dataset.x === 'add') openTxForm(null, { rec: true });
        else {
          const r = S.recurring.find(x => x.id === b.dataset.id);
          if (r) openRecEdit(r);
        }
      });
    },
  });
}

function openRecEdit(r) {
  const c = catOf(r);
  // 외화 고정지출이면 그 통화로 편집 (기록할 때마다 그때 환율로 환산)
  const code = r.ocur || S.settings.currency, cc = curOf(code);
  const pre = cc.suffix ? '' : `<span class="amount-cur">${cc.sym}</span>`, suf = cc.suffix ? `<span class="amount-cur">${cc.sym}</span>` : '';
  openSheet({
    title: '반복 내역 편집',
    body: `<p class="note">${esc(c.icon)} ${esc(c.name)}${r.method ? ' · ' + esc(r.method) : ''}</p>
      <div class="f-label">금액</div>
      <label class="amount-box sm">${pre}<input id="r-amt" inputmode="decimal" autocomplete="off" value="${amountToInput(r.ocur ? r.oamt : r.amount, cc.dec)}">${suf}</label>
      ${r.ocur ? `<p class="conv">${esc(code)} 금액이에요. 매달 기록할 때 그날 환율로 ${esc(S.settings.currency)}로 바꿔요.</p>` : ''}
      <div class="f-label">매월 기록일·시간</div>
      <div class="date-row"><select id="r-day" class="input">${Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}" ${r.day === i + 1 ? 'selected' : ''}>매월 ${i + 1}일${i + 1 >= 29 ? ' (없는 달은 말일)' : ''}</option>`).join('')}</select>
        <input type="time" id="r-time" class="input time" value="${r.time || ''}" aria-label="시간"></div>
      <div class="f-label">메모</div>
      <input id="r-memo" class="input" maxlength="60" value="${esc(r.memo)}" autocomplete="off">
      <div class="f-label">상세 <small>(선택)</small></div>
      <div class="chips tags" id="r-tags"></div>
      <textarea id="r-detail" class="input area detail" maxlength="${DETAIL_MAX}" rows="2" autocomplete="off">${esc(r.detail || '')}</textarea>
      <label class="check"><input type="checkbox" id="r-excl" ${r.excl ? 'checked' : ''}>
        <span><b>지출 합계에서 빼기</b><small>매달 기록되는 내역을 월 지출·통계에 넣지 않아요</small></span></label>
      <p class="hint">변경 내용은 앞으로 기록될 내역부터 적용돼요. 삭제해도 이미 기록된 내역은 남아 있어요.</p>`,
    footer: '<button class="btn ghost danger-ink" data-f="del">삭제</button><button class="btn primary grow" data-f="save">저장</button>',
    mount(w) {
      const amt = $('#r-amt', w);
      const calc = mountCalc(amt, () => cc.dec);
      autoGrow($('#r-detail', w));
      mountTags($('#r-tags', w), $('#r-detail', w));
      $('.sheet-foot', w).addEventListener('click', async e => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        if (b.dataset.f === 'save') {
          calc.evaluate();
          const v = calcValue(amt.value, cc.dec);
          if (!(v > 0)) { toast(CALC_OP.test(amt.value) ? '계산식을 확인해 주세요' : '금액을 입력해 주세요'); return; }
          const time = validHM($('#r-time', w).value) ? $('#r-time', w).value : '';
          const detail = cleanDetail($('#r-detail', w).value) || undefined;
          learnTags(detail, r.detail);
          Object.assign(r, { day: Number($('#r-day', w).value), memo: $('#r-memo', w).value.trim(), detail, time, excl: $('#r-excl', w).checked ? 1 : undefined });
          if (r.ocur) Object.assign(r, { oamt: v, amount: toBase(v, r.ocur) ?? r.amount });
          else r.amount = v;
          commit();
          closeSheet();
          toast('반복 내역을 수정했어요');
          return;
        }
        const ok = await confirmBox('이 반복 내역을 삭제할까요?<br><small>이미 기록된 내역은 지워지지 않아요.</small>', { ok: '삭제', danger: true });
        if (!ok) return;
        S.recurring.splice(S.recurring.indexOf(r), 1);
        commit();
        closeSheet();
      });
    },
  });
}

/* ================= 결제 알림 자동 기록 ================= */
const DOLLAR_BASES = ['SGD', 'USD', 'AUD', 'HKD'];
const NOTIF_STATUS = {
  saved: ['기록됨', 'ok'], review: ['확인 필요', 'warn'], ignored: ['무시', 'mute'],
  dup: ['중복', 'mute'], blocked: ['차단한 앱', 'mute'], off: ['꺼짐', 'mute'], temp: ['임시 거래', 'mute'],
};
const fmtTime = ts => {
  const d = new Date(ts);
  return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/** 알림을 보낸 앱 이름과 비슷한 결제수단이 있으면 그것, 없으면 기본 결제수단 */
function guessMethod(app) {
  const k = NP.normKey(app);
  if (k.length >= 2) {
    const m = S.methods.find(x => {
      const mk = NP.normKey(x);
      return mk.length >= 2 && (k.includes(mk) || mk.includes(k));
    });
    if (m) return m;
  }
  return S.methods[0] || '';
}

/** 결제 뒤 이 시간 안에 같은 금액이 전액 취소되면 임시 거래(택시·주유 선결제, 카드 확인 등)로 보고 둘 다 지움 */
const TEMP_WINDOW = 60 * 60 * 1000;
/** 내역의 시각(ms): 자동 기록은 알림 시각, 직접 입력은 날짜+시간 */
function txTs(t) {
  if (t.auto && t.created) return t.created;
  const d = parseYmd(t.date);
  if (validHM(t.time)) d.setHours(+t.time.slice(0, 2), +t.time.slice(3));
  return d.getTime();
}
/** 지출의 결제 통화·금액 (외화로 기록했으면 원래 금액) */
const payOf = t => ({ currency: t.ocur || S.settings.currency, amount: t.ocur ? t.oamt : t.amount });
/** 같은 결제인지 보는 열쇠: 환불 여부 | 통화 | 금액 | 가맹점 (임시 거래로 지운 뒤 늦게 온 중복 알림 거르기) */
const tkeyOf = (refund, currency, amount, merchant) => `${refund ? 1 : 0}|${currency || ''}|${amount}|${NP.normKey(merchant || '')}`;

/**
 * 같은 결제를 두 앱이 함께 알려 주는 경우 [우선 앱, 다음 앱]: 우선 앱 알림으로 한 번만 기록.
 * KB Pay(카드 사용 알림, 가맹점 이름이 온전함) > KB스타뱅킹(계좌 출금 알림, 가맹점 이름이 잘림).
 * 카카오페이 앱(결제한 곳 이름이 있음) > KB스타뱅킹의 '카카오페이' 출금 알림 (세 번째 값: 다음 앱 쪽 가맹점이 이것일 때만 짝).
 * 계좌에서만 나가는 출금(자동이체·간편결제 등)은 KB스타뱅킹 알림만 오므로 그대로 기록.
 */
const KAKAO_PAY = 'com.kakaopay.app';
const PREFER = [[KB_PAY, KB_STAR], [KAKAO_PAY, KB_STAR, '카카오페이']];
/** 결제 뒤 가맹점 이름을 다듬어 같은 결제를 한 번 더 알리는 지갑 앱 (Google Wallet, Samsung Wallet) */
const WALLET_APPS = ['com.google.android.apps.walletnfcrel', 'com.samsung.android.spay'];
const WALLET_REPEAT_MS = 3 * 60 * 60 * 1000;
/** 가맹점 이름 비교에서 빼는 흔한 업종·법인 낱말 */
const GENERIC_TOKENS = new Set([
  'group', 'company', 'holdings', 'enterprise', 'services', 'solutions', 'trading', 'investment',
  'global', 'online', 'center', 'centre', 'singapore', 'store', 'shop', 'mart', 'food', 'cafe',
  'coffee', 'restaurant', 'hawker', 'kitchen', 'delicacies',
]);
const nameTokens = s => String(s || '').toLowerCase().split(/[^a-z0-9가-힣]+/).filter(t => t.length >= 4 && !GENERIC_TOKENS.has(t));
/** 서로 다른 앱의 가맹점 이름이 같은 곳인지 (완전 일치 / 3자 이상 앞부분 일치 / 4자 이상 핵심 낱말 겹침) */
function sameMerchant(a, b) {
  const ka = NP.normKey(a), kb = NP.normKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (ka.length >= 3 && kb.length >= 3 && (ka.startsWith(kb) || kb.startsWith(ka))) return true;
  const ta = nameTokens(a), tb = nameTokens(b);
  return ta.length > 0 && ta.some(t => tb.includes(t));
}
/**
 * 지갑 앱의 3시간 안 재알림 (다음 결제를 할 때 이전 결제·취소를 다시 알리기도 함).
 * - 은행·카드 앱이 같은 금액·가맹점을 이미 알렸으면 같은 결제: 새 결제라면 은행 알림이 먼저 와서 따로 적힘
 * - 지갑 앱끼리는 가맹점 표기가 다를 때만 (이름까지 같으면 같은 가게에서 또 결제한 것일 수 있음)
 */
function walletRepeat(pkg, hit, merchant, time, selfId, refund) {
  if (!WALLET_APPS.includes(pkg) || !merchant) return false;
  return S.notifLog.some(l => {
    if (l.id === selfId || !(time > l.time && time - l.time < WALLET_REPEAT_MS)) return false;
    if (!['saved', 'dup', 'temp'].includes(l.status) && !l.hold) return false;
    const q = NP.parse(logSource(l));
    if (!q.ok || !!q.refund !== !!refund || !q.merchant) return false;
    if (WALLET_APPS.includes(l.pkg) && NP.normKey(q.merchant) === NP.normKey(merchant)) return false;
    const sameAmt = q.amounts.some(a => Math.abs(a.amount - hit.amount) < 0.005 && (!a.currency || !hit.currency || a.currency === hit.currency));
    return sameAmt && sameMerchant(q.merchant, merchant);
  });
}
/**
 * 결제 보류(on hold) 뒤에 '실제 결제' 알림을 따로 보내는 앱. 이 앱의 보류와 함께 온 은행 알림만 가승인으로 보고 뺌.
 * TADA 등은 보류 뒤 알림이 더 오지 않아서 은행 알림이 유일한 결제 기록임 (빼면 결제가 통째로 빠짐).
 */
const HOLD_THEN_CHARGE = ['com.grabtaxi.passenger'];
/** Grab 결제 보류(on hold)와 은행 카드 가승인이 함께 오는 시간 창 (보통 0~1초) */
const HOLD_PAIR_MS = 30 * 1000;
/** 가승인 취소·예약번호 중복 확인 시간 창 */
const HOLD_REV_MS = 24 * 60 * 60 * 1000;
const resolveHoldCur = a => a.currency || (DOLLAR_BASES.includes(S.settings.currency) && String(a.raw || '').includes('$') ? S.settings.currency : null);
const sameAmtInList = (amounts, hit) => Array.isArray(amounts) && amounts.some(a => {
  const c = resolveHoldCur(a);
  return Math.abs(a.amount - hit.amount) < 0.005 && (!c || !hit.currency || c === hit.currency);
});
/** 은행 결제 알림 직전·직후에 같은 금액의 결제 보류(hold) 알림(Grab)이 함께 왔는지 */
function findCompanionHold(pkg, hit, fullText, time, selfId) {
  const hay = NP.normKey(fullText);
  if (!hay) return null;
  return S.notifLog.find(l => {
    if (l.id === selfId || l.pkg === pkg || !HOLD_THEN_CHARGE.includes(l.pkg) || S.settings.notifBlock.includes(l.pkg)) return false;
    if (Math.abs(l.time - time) > HOLD_PAIR_MS) return false;
    const ak = NP.normKey(l.app);
    if (ak.length < 3 || !hay.includes(ak)) return false;
    const q = NP.parse(logSource(l));
    return !!q.hold && sameAmtInList(q.amounts, hit);
  }) || null;
}
/** 은행 가승인 알림이 0.1초 먼저 적힌 직후 Grab on hold 알림이 온 경우, 방금 적은 가승인 지출을 찾음 */
function findCompanionBankHoldTx(holdPkg, holdApp, holdAmounts, time, selfId) {
  if (!HOLD_THEN_CHARGE.includes(holdPkg) || S.settings.notifBlock.includes(holdPkg) || !Array.isArray(holdAmounts) || !holdAmounts.length) return null;
  const ak = NP.normKey(holdApp);
  if (ak.length < 3) return null;
  for (const l of S.notifLog) {
    if (l.id === selfId || l.status !== 'saved' || !l.txId || l.pkg === holdPkg) continue;
    if (Math.abs(l.time - time) > HOLD_PAIR_MS) continue;
    if (!NP.normKey(`${l.text || ''} ${l.memo || ''}`).includes(ak)) continue;
    const tx = S.tx.find(t => t.id === l.txId && t.auto && !t.refund);
    if (tx && sameAmtInList(holdAmounts, payOf(tx))) return { log: l, tx };
  }
  return null;
}
/** 배차 취소 등으로 온 가승인 취소(reversed) 알림: 24시간 안의 무시된 가승인(hold)과 짝지음 */
function findHoldForReversal(hit, merchant, bookingId, time, selfId) {
  const mKey = NP.normKey(merchant);
  return S.notifLog.find(l => {
    if (l.id === selfId || !l.hold || time < l.time - 60e3 || time - l.time > HOLD_REV_MS) return false;
    const amtOk = (l.tkey && sameTkey(l.tkey, tkeyOf(0, hit.currency || S.settings.currency, hit.amount, '')))
      || sameAmtInList((NP.parse(logSource(l)) || {}).amounts, hit);
    if (!amtOk) return false;
    if (bookingId && NP.findBookingId(l.text) === bookingId) return true;
    if (merchant && l.memo && sameMerchant(l.memo, merchant)) return true;
    return !!(mKey.length >= 4 && NP.normKey(l.text).includes(mKey));
  }) || null;
}
/** 예약번호(Grab A-...)가 같은 결제가 다른 앱에서 24시간 안에 이미 기록됐는지 (on hold 누락 시 2차 방어) */
function findBookingDup(pkg, bookingId, hit, time, selfId) {
  if (!bookingId) return null;
  return S.notifLog.find(l => {
    if (l.id === selfId || l.status !== 'saved' || !l.txId || l.pkg === pkg) return false;
    if (Math.abs(l.time - time) > HOLD_REV_MS) return false;
    if (NP.findBookingId(l.text) !== bookingId) return false;
    const tx = S.tx.find(t => t.id === l.txId && !t.refund);
    if (!tx) return false;
    const pay = payOf(tx);
    return Math.abs(pay.amount - hit.amount) < 0.005 && (!pay.currency || !hit.currency || pay.currency === hit.currency);
  }) || null;
}
/** 1 = a가 우선, -1 = b가 우선, 0 = 짝이 아님 */
const pairRank = (a, b) => {
  for (const [p, s] of PREFER) {
    if (a === p && b === s) return 1;
    if (a === s && b === p) return -1;
  }
  return 0;
};
/** 두 앱의 알림은 보통 같은 초에 옴 */
const PAIR_MS = 5 * 60 * 1000;
/**
 * 두 알림의 열쇠(tkey)가 같은 결제를 가리키는지: 환불 여부·통화·금액이 같으면 같은 결제.
 * 가맹점 이름은 앱마다 다르게 적혀서(카카오_택 / 카카오T택시) 보지 않음. 알림 하나는 한 번만 짝지으므로
 * 같은 금액을 여러 번 결제해도 건수는 맞음.
 */
function sameTkey(a, b) {
  const [r1, c1, m1] = String(a || '').split('|'), [r2, c2, m2] = String(b || '').split('|');
  return r1 === r2 && c1 === c2 && Math.abs(Number(m1) - Number(m2)) < 0.005;
}
/** 짝 앱에서 온, 아직 짝지어지지 않은 같은 결제 알림 (시간이 가장 가까운 것) */
function findPairLog(pkg, tkey, time, selfId) {
  if (!pkg || !PREFER.some(p => p.includes(pkg))) return null;
  // 가맹점이 정해진 짝(카카오페이)은 다음 앱 쪽 알림의 가맹점까지 맞아야 함
  const shopOk = l => {
    const [, second, shop] = PREFER.find(([p, s]) => (p === pkg && s === l.pkg) || (p === l.pkg && s === pkg));
    return !shop || String((pkg === second ? tkey : l.tkey) || '').split('|')[3] === shop;
  };
  return S.notifLog
    .filter(l => l.id !== selfId && !l.pair && pairRank(pkg, l.pkg) !== 0 && (l.status === 'saved' || l.status === 'temp')
      && Math.abs(l.time - time) < PAIR_MS && sameTkey(l.tkey, tkey) && shopOk(l))
    .sort((x, y) => Math.abs(x.time - time) - Math.abs(y.time - time))[0] || null;
}
/**
 * 취소 알림의 원래 결제: 3일 안의 같은 금액 지출 중 가장 최근 것 (이미 취소된 건 제외).
 * shopKey가 있으면 가맹점도 같아야 함 (KB '출금취소'처럼 가맹점 없이 오면 금액만 봄).
 */
function findOriginalPay(hit, time, skipId, shopKey = '') {
  const base = S.settings.currency;
  const same = t => (t.ocur ? t.ocur === hit.currency && Math.abs(t.oamt - hit.amount) < 0.005
    : (hit.currency === base || !hit.currency) && Math.abs(t.amount - hit.amount) < 0.005);
  const sameShop = t => {
    if (!shopKey) return true;
    const k = NP.normKey(t.memo);
    return k.length >= 2 && (k === shopKey || k.startsWith(shopKey) || shopKey.startsWith(k));
  };
  const exp = S.tx.filter(t => t.type === 'expense' && t.id !== skipId && same(t));
  const cands = exp.filter(t => !t.refund && sameShop(t) && txTs(t) <= time + 2 * 60e3 && txTs(t) > time - 3 * 864e5).sort((a, b) => txTs(b) - txTs(a));
  return cands.find(o => !exp.some(r => r.refund && NP.normKey(r.memo) === NP.normKey(o.memo) && txTs(r) >= txTs(o))) || null;
}
/** 자동 기록한 결제가 곧바로 전액 취소됐는지 (설정에서 끌 수 있음) */
const isTempPair = (orig, cancelTime) => S.settings.tempDelete && !!orig && !!orig.auto && cancelTime - txTs(orig) <= TEMP_WINDOW;

/** 알림 하나를 어떻게 처리할지 결정합니다 (데이터는 바꾸지 않음). */
function analyzeNotif(n, { skipId, logId, paired } = {}) {
  const time = Number(n.time) || Date.now();
  const app = String(n.app || n.pkg || '알림').slice(0, 40);
  if (!S.settings.autoNotif) return { status: 'off', note: '자동 기록이 꺼져 있음' };
  if (n.pkg && S.settings.notifBlock.includes(n.pkg)) return { status: 'blocked', note: '무시하도록 설정한 앱' };
  const p = NP.parse(n);
  if (!p.ok) {
    if (p.hold) {
      if (!HOLD_THEN_CHARGE.includes(n.pkg)) return { status: 'ignored', note: '결제 전 금액 보류(hold) 알림 — 은행·카드 알림으로 기록' };
      const dropHold = findCompanionBankHoldTx(n.pkg, app, p.amounts, time, logId);
      return { status: 'ignored', hold: 1, dropHold, note: p.reason };
    }
    return { status: 'ignored', note: p.reason };
  }
  if (p.type !== 'expense' && !p.refund) return { status: 'ignored', note: '입금 알림 (지출만 기록)' };
  const refund = p.refund ? 1 : 0;
  const base = S.settings.currency;
  // '$'만 있으면 기본 통화가 달러 계열일 때 기본 통화로 간주
  const amounts = p.amounts.map(a => ({ ...a, currency: a.currency || (DOLLAR_BASES.includes(base) && a.raw.includes('$') ? base : null) }));
  const hit = amounts.find(a => a.currency === base) || amounts[0];
  let amount = null, orig = null;
  if (hit.currency === base) amount = roundCur(hit.amount);
  else if (hit.currency && rateOf(hit.currency) > 0) {
    amount = Math.max(toBase(hit.amount, hit.currency), 1 / 10 ** cur().dec);
    orig = { ocur: hit.currency, oamt: hit.amount, orate: rateOf(hit.currency) };
  }
  // 취소면 원래 결제를 찾음 (전액 취소)
  const origPay = refund ? findOriginalPay(hit, time, skipId, p.merchant ? NP.normKey(p.merchant) : '') : null;
  if (origPay && origPay.ocur && origPay.ocur === hit.currency) {
    // 결제 때 환율 그대로 되돌려 합계가 정확히 0이 되게
    amount = origPay.amount;
    orig = { ocur: origPay.ocur, oamt: origPay.oamt, orate: origPay.orate };
  }
  // 가맹점 없는 취소는 원래 결제의 가맹점·카테고리를 따름
  const orig0 = p.merchant ? null : origPay;
  const memo = p.merchant || (orig0 && orig0.memo) || app;
  const key = NP.normKey(memo);
  const tkey = tkeyOf(refund, hit.currency || base, hit.amount, p.merchant);
  const near = t0 => Math.abs(t0 - time) < 10 * 60 * 1000;
  // Grab 결제 보류(on hold)와 30초 안에 함께 온 은행 가승인 알림은 기록하지 않음 (실제 결제 알림으로 기록)
  if (!refund) {
    const holdMate = findCompanionHold(n.pkg, hit, `${n.title || ''} ${n.text || ''}`, time, logId);
    if (holdMate) return { status: 'ignored', hold: 1, memo, tkey, note: `${holdMate.app} 결제 보류(hold)와 함께 온 가승인 — 실제 결제 알림으로 기록`.slice(0, 80) };
  }
  // 무시해 둔 가승인이 나중에 취소(reversed)된 경우 환불로 적지 않고 무시
  if (refund && !origPay && findHoldForReversal(hit, p.merchant, p.bookingId, time, logId)) {
    return { status: 'ignored', note: '결제 보류(가승인) 취소 알림 (기록하지 않음)' };
  }
  // 같은 결제를 두 앱이 함께 알려 주면(KB Pay + KB스타뱅킹) 우선 앱 것으로 한 번만 기록
  const mate = paired ? null : findPairLog(n.pkg, tkey, time, logId);
  let replace = null;
  if (mate) {
    const mateTx = mate.status === 'saved' && mate.txId && S.tx.find(t => t.id === mate.txId);
    // 짝이 우선 앱이거나, 짝 기록을 임시 거래로 지웠거나 사용자가 지웠으면 이 알림은 기록하지 않음
    if (pairRank(n.pkg, mate.pkg) < 0 || !mateTx)
      return { status: 'dup', note: `${mate.app} 알림과 같은 결제 (${mate.status === 'temp' ? '임시 거래로 지움' : '한 번만 기록'})`.slice(0, 80), pairId: mate.id };
    // 이 알림이 우선 앱이면 먼저 적힌 짝 기록을 이 알림 내용으로 바꿈
    replace = { txId: mateTx.id, logId: mate.id };
  }
  // on hold 알림을 놓쳐 은행 가승인이 먼저 적혔더라도, 같은 예약번호의 실결제가 오면 중복으로 처리
  if (!refund && !replace && p.bookingId && findBookingDup(n.pkg, p.bookingId, hit, time, logId))
    return { status: 'dup', note: '같은 예약번호의 결제가 이미 기록됨' };
  const srcApp = t => (S.notifLog.find(e => e.txId === t.id) || {}).pkg;
  // 결제 직후 취소가 오는 경우가 있으므로 환불 여부까지 같아야 중복으로 봄 (짝 앱끼리는 위에서 따로 처리).
  // 서로 다른 앱(은행↔지갑 등)은 지점 번호·표기 차이(McDonalds 930144 ↔ McDonald's)도 같은 가게로 봄
  const twins = S.tx.filter(t => t.id !== skipId && t.auto && t.type === 'expense' && !!t.refund === !!refund && amount !== null && Math.abs(t.amount - amount) < 0.005 && near(t.created || 0)
    && !(replace && t.id === replace.txId) && !(n.pkg && pairRank(n.pkg, srcApp(t)) !== 0)
    && ((n.pkg && srcApp(t) === n.pkg) ? NP.normKey(t.memo) === key : sameMerchant(t.memo, memo)));
  // 같은 앱에서 내용(잔액·시각 등)이 다른 알림이 또 왔으면 따로 한 결제 (한 가게에서 나눠 결제 등).
  // 다른 앱(문자·카드 앱)에서 온 같은 결제나, 같은 앱의 똑같은 알림이 다시 온 것만 중복으로 봄
  const text0 = [n.title, n.text].filter(Boolean).join(' · ').slice(0, 400);
  const balOf = s => (String(s).match(/잔액\s*:?\s*([\d,]+)/) || [])[1] || '';
  const separate = t => {
    const l = S.notifLog.find(e => e.txId === t.id);
    if (!l || !n.pkg || l.pkg !== n.pkg) return false;
    const b0 = balOf(text0), b1 = balOf(l.text);
    return b0 && b1 ? b0 !== b1 : l.text !== text0; // 잔액이 있으면 잔액으로 판단
  };
  const splitPay = twins.some(separate);
  const dup =
    twins.some(t => !separate(t)) ||
    S.inbox.some(i => !!i.refund === !!refund && i.amountOrig === hit.amount && sameMerchant(i.memo, memo) && near(i.time)) ||
    // 임시 거래로 지운 결제·취소의 중복 알림 (몇 분 안에 오는 문자·앱 알림 중복만; 같은 금액의 실제 요금은 보통 더 늦게 옴)
    S.notifLog.some(l => l.status === 'temp' && l.tkey === tkey && Math.abs(l.time - time) < 3 * 60 * 1000);
  if (dup) return { status: 'dup', note: '같은 결제가 이미 기록됨 (문자·앱 알림 중복 등)' };
  // 지갑 앱이 같은 결제·취소를 나중에 다시 알리는 경우 (취소 재알림이 그 뒤의 새 결제를 지우지 않게 임시 거래보다 먼저 봄)
  if (!replace && walletRepeat(n.pkg, hit, p.merchant, time, logId, refund))
    return { status: 'dup', note: `지갑 앱이 다시 알린 같은 ${refund ? '취소' : '결제'}` };
  // 결제 직후 전액 취소 = 임시 거래: 결제 기록을 지우고 취소도 남기지 않음
  if (isTempPair(origPay, time)) return { status: 'temp', note: `결제 직후 전액 취소된 임시 거래 (${origPay.memo} 결제 기록을 지움)`.slice(0, 80), origId: origPay.id, memo, tkey, hit, time };
  // 가맹점을 못 찾아 앱 이름으로 적은 기록끼리는 카테고리를 따라가지 않음 (은행 앱 알림이 모두 한 카테고리로 몰리지 않게).
  // 학습은 이 알림보다 앞선 기록만 봄 (다시 인식할 때 나중 기록 때문에 예전 카테고리가 바뀌지 않게)
  const cat = orig0 && S.categories.expense.some(c => c.id === orig0.cat) ? orig0.cat
    : NP.guessCategory(memo, 'expense', p.merchant ? expTx().filter(t => t.id !== skipId && !(replace && t.id === replace.txId) && txTs(t) <= time).sort(sortTx) : [], S.categories.expense, `${n.title || ''} ${n.text || ''}`);
  const info = { type: 'expense', refund, memo, merchantFound: !!p.merchant, date: ymd(new Date(time)), cat, time, app, hit, amount, orig, tkey, splitPay, replace, method: guessMethod(app) };
  if (amount === null) return { status: 'review', note: hit.currency ? `${hit.currency} 환율이 없어 확인 필요` : '통화를 알 수 없어 확인 필요', ...info };
  return { status: 'saved', note: '', ...info };
}

/** 분석 결과를 실제로 반영하고 인식 기록에 남깁니다. */
function processNotif(n) {
  const a = analyzeNotif(n);
  // 무시하도록 설정한 앱은 인식 기록을 채우지 않음
  if (a.status === 'blocked') return { status: 'blocked' };
  const entry = {
    id: uid(), time: Number(n.time) || Date.now(), app: String(n.app || n.pkg || '').slice(0, 40), pkg: String(n.pkg || ''),
    text: [n.title, n.text].filter(Boolean).join(' · ').slice(0, 400),
    // 다시 인식할 때 쓰는 원문 (제목·본문 따로)
    src: { title: String(n.title || '').slice(0, 200), text: String(n.text || '').slice(0, 400) },
  };
  applyNotif(a, entry);
  S.notifLog.unshift(entry);
  if (S.notifLog.length > NOTIF_MAX) S.notifLog.length = NOTIF_MAX;
  return entry;
}
/** 임시 거래: 원래 결제 기록(과 이미 적은 취소 기록)을 지우고 인식 기록에 표시 */
function dropTempPair(orig, cancelEntry, refundTx) {
  S.tx = S.tx.filter(t => t !== orig && t !== refundTx);
  const pay = payOf(orig);
  const amt = fmtCur(pay.amount, pay.currency);
  const le = S.notifLog.find(l => l.txId === orig.id);
  if (le) {
    // 나중에 같은 결제 알림이 또 와도(문자·앱 중복) 다시 적지 않게 열쇠를 남김
    le.tkey = le.tkey || tkeyOf(0, pay.currency, pay.amount, le.memo && le.memo !== le.app ? le.memo : '');
    Object.assign(le, { status: 'temp', note: `바로 취소된 임시 거래 · ${amt} 기록 지움` });
    delete le.txId;
  }
  Object.assign(cancelEntry, { status: 'temp', note: `임시 거래 취소 · ${orig.memo} ${amt} 결제 기록 지움`.slice(0, 80) });
  delete cancelEntry.txId;
}
/** 분석 결과로 내역(또는 확인 필요)을 만들고 인식 기록 항목을 채움 */
function applyNotif(a, entry) {
  Object.assign(entry, { status: a.status, note: a.note });
  delete entry.txId;
  if (a.tkey) entry.tkey = a.tkey;
  if (a.hold) entry.hold = 1;
  if (a.status === 'ignored' && a.memo) entry.memo = a.memo;
  if (a.dropHold) {
    // 은행 가승인이 0.1초 먼저 적힌 직후 on hold 알림이 온 경우 → 방금 적은 가승인 지출을 지움
    S.tx = S.tx.filter(t => t !== a.dropHold.tx);
    Object.assign(a.dropHold.log, { status: 'ignored', hold: 1, note: `${entry.app} 결제 보류(hold)와 함께 온 가승인 — 기록 지움`.slice(0, 80) });
    delete a.dropHold.log.txId;
  }
  // 짝 앱 알림과 같은 결제로 묶음 (한 알림은 한 번만 짝지음)
  const mate = a.pairId ? S.notifLog.find(l => l.id === a.pairId) : a.replace ? S.notifLog.find(l => l.id === a.replace.logId) : null;
  if (mate) {
    entry.pair = mate.id;
    mate.pair = entry.id;
  }
  if (a.status === 'saved' && a.replace) {
    // 먼저 적힌 짝 기록(KB스타뱅킹)을 우선 앱(KB Pay) 내용으로 바꿈. 사용자가 고친 메모·카테고리는 그대로 둠
    const tx = S.tx.find(t => t.id === a.replace.txId);
    if (tx) {
      if (!mate || tx.memo === (mate.memo || mate.app)) tx.memo = a.memo;
      if (!mate || !mate.autoCat || tx.cat === mate.autoCat) tx.cat = a.cat;
      entry.txId = tx.id;
      entry.memo = a.memo;
      entry.autoCat = a.cat;
      entry.note = `${catOf(tx).name} · ${tx.refund ? `환불 +${money(tx.amount)}` : money(tx.amount)}`;
    }
    if (mate) {
      Object.assign(mate, { status: 'dup', note: `${entry.app} 알림으로 대신 기록`.slice(0, 80) });
      delete mate.txId;
    }
    return;
  }
  if (a.status === 'saved') {
    const tx = { id: uid(), type: a.type, amount: a.amount, cat: a.cat, date: a.date, time: hmOf(a.time), memo: a.memo, method: a.method, created: a.time, auto: 1 };
    if (a.orig && CUR[a.orig.ocur]) Object.assign(tx, a.orig);
    if (a.refund) tx.refund = 1;
    S.tx.push(tx);
    entry.txId = tx.id;
    entry.memo = a.memo;
    entry.autoCat = a.cat;
    entry.note = `${catOf(tx).name} · ${a.refund ? `환불 +${money(a.amount)}` : money(a.amount)}`;
  } else if (a.status === 'review') {
    S.inbox.unshift({ id: uid(), time: a.time, type: a.type, cat: a.cat, memo: a.memo, date: a.date, currency: a.hit.currency || '?', amountOrig: a.hit.amount, app: a.app, refund: a.refund || undefined });
    if (S.inbox.length > 50) S.inbox.length = 50;
  } else if (a.status === 'temp') {
    const o = S.tx.find(t => t.id === a.origId);
    entry.memo = a.memo;
    if (o) dropTempPair(o, entry);
  }
}
/** 인식 기록의 원문 (예전 기록은 '제목 · 본문'을 나눔) */
function logSource(e) {
  if (e.src) return e.src;
  const i = (e.text || '').indexOf(' · ');
  return i > 0 ? { title: e.text.slice(0, i), text: e.text.slice(i + 3) } : { title: '', text: e.text || '' };
}
/**
 * 지금 규칙으로 인식 기록을 다시 처리 (오래된 것부터).
 * - 무시했던 알림이 이제 결제·취소로 보이면 새로 기록
 * - 자동 기록한 결제와 곧바로 온 전액 취소는 임시 거래로 보고 둘 다 지움
 * - 자동 기록한 내역은 사용자가 고치지 않은 가맹점(메모)·카테고리만 바로잡음 (금액·날짜는 그대로)
 */
function reprocessLog() {
  let fixed = 0, added = 0, cleaned = 0;
  for (const e of [...S.notifLog].reverse()) {
    const n = { ...logSource(e), app: e.app, pkg: e.pkg, time: e.time };
    if (e.status === 'ignored') {
      const a = analyzeNotif(n, { logId: e.id, paired: !!e.pair });
      if (!['saved', 'review', 'temp'].includes(a.status)) continue;
      applyNotif(a, e);
      if (a.status === 'temp') cleaned++;
      else added++;
    } else if (e.status === 'dup' && !e.pair) {
      // 예전 규칙에서 중복으로 본 같은 앱의 연이은 결제 → 따로 기록 (원래 결제를 지워서 안 보이게 된 경우는 그대로 둠)
      const a = analyzeNotif(n, { logId: e.id });
      if (a.status !== 'saved' || !a.splitPay) continue;
      applyNotif(a, e);
      added++;
    } else if (e.status === 'saved') {
      const tx = e.txId && S.tx.find(t => t.id === e.txId);
      if (!tx || !tx.auto) continue;
      if (tx.refund) {
        // 이미 환불로 적어 둔 결제 직후 취소 → 임시 거래로 정리
        const o = findOriginalPay(payOf(tx), txTs(tx), tx.id, NP.normKey(tx.memo));
        if (isTempPair(o, txTs(tx))) {
          dropTempPair(o, e, tx);
          cleaned++;
          continue;
        }
      }
      const a = analyzeNotif(n, { skipId: tx.id, logId: e.id, paired: !!e.pair });
      if (a.status !== 'saved' || !!a.refund !== !!tx.refund) continue;
      // 앱이 자동으로 적은 값 (예전 기록은 메모 = 앱 이름, 카테고리 = 인식 기록 문구 앞부분)
      const autoMemo = e.memo || e.app;
      const autoCat = e.autoCat || (S.categories.expense.find(c => c.name === (e.note || '').split(' · ')[0]) || {}).id || '';
      let changed = false;
      // 사용자가 고치지 않고 자동으로 적은 값 그대로일 때만 바꿈
      if (tx.memo === autoMemo && a.memo !== tx.memo) { tx.memo = a.memo; changed = true; }
      if (autoCat && tx.cat === autoCat && a.cat !== tx.cat) { tx.cat = a.cat; changed = true; }
      e.memo = tx.memo === a.memo ? a.memo : autoMemo;
      e.autoCat = tx.cat === a.cat ? a.cat : autoCat;
      if (a.tkey) e.tkey = a.tkey;
      if (changed) {
        e.note = `${catOf(tx).name} · ${tx.refund ? `환불 +${money(tx.amount)}` : money(tx.amount)}`;
        fixed++;
      }
    }
  }
  return { fixed, added, cleaned };
}

/** 안드로이드 쪽에 쌓인 알림을 가져와 처리 (앱을 열거나 알림이 올 때 호출) */
function pullNative() {
  if (!NATIVE) return;
  let list = [];
  try {
    list = JSON.parse(nativeCall('takePending', '[]') || '[]');
  } catch {
    list = [];
  }
  if (!Array.isArray(list) || !list.length) {
    render();
    for (const s of sheets) if (s.live) s.refresh();
    return;
  }
  list.sort((a, b) => (a.time || 0) - (b.time || 0));
  // 처리 순간의 상태도 기억 (같은 묶음 안에서 결제가 뒤이은 취소로 임시 거래가 되면 최종 상태가 바뀜)
  const res = list.map(n => { const e = processNotif(n); return { e, first: e.status }; });
  const saved = res.filter(r => r.e.status === 'saved').length;
  const review = res.filter(r => r.e.status === 'review').length;
  const temp = res.filter(r => r.first === 'temp').length; // 임시 거래 쌍의 수 (취소 알림 기준)
  const byStatus = {};
  for (const r of res) byStatus[r.first] = (byStatus[r.first] || 0) + 1;
  diagEv('pull', `${list.length}건 ${Object.entries(byStatus).map(([k, v]) => `${k} ${v}`).join(', ')}${list.some(n => n.recovered) ? ' (놓친 알림 포함)' : ''}`);
  commit();
  if (saved || review || temp) {
    const msg = [saved && `결제 알림 ${saved}건 자동 기록`, review && `확인 필요 ${review}건`, temp && `바로 취소된 임시 거래 ${temp}건 지움`].filter(Boolean).join(' · ');
    toast(msg, { label: '보기', fn: openNotifLog });
  }
}
window.__gagyebuNativeNotif = pullNative;

function openInbox() {
  openSheet({
    title: '확인이 필요한 결제 알림',
    live: true,
    body: () => {
      if (!S.inbox.length) return '<p class="empty-sm">확인할 알림이 없어요 👍</p>';
      return `<p class="hint">${Object.keys(CUR).join('·')}가 아니거나 통화를 알 수 없는 알림이에요. 눌러서 ${esc(S.settings.currency)} 금액을 확인하고 기록하세요.</p>
        <div class="card-in">${S.inbox.map(i => {
          const c = catOf(i);
          const rate = rateOf(i.currency);
          const o = CUR[i.currency] ? fmtCur(i.amountOrig, i.currency) : `${i.currency} ${i.amountOrig.toLocaleString('ko-KR')}`;
          return `<div class="inbox-row"><button class="tx" data-x="rec" data-id="${esc(i.id)}"><span class="tx-icon" style="${catStyle(c.id)}">${esc(c.icon)}</span>
            <span class="tx-main"><span class="tx-title">${esc(i.memo)}</span>
              <span class="tx-sub">${esc(o)} · ${fmtTime(i.time)} · ${esc(i.app)}</span></span>
            <span class="tx-amt ${i.refund ? 'inc-ink' : ''}">${rate > 0 ? (i.refund ? '+' : '≈ ') + money(i.amountOrig / rate) : (i.refund ? '환불 ' : '') + '기록 ›'}</span></button>
            <button class="icon-btn sm" data-x="del" data-id="${esc(i.id)}" aria-label="삭제">${ICON.close}</button></div>`;
        }).join('')}</div>
        <button class="btn block" data-x="rates">💱 환율 보기</button>`;
    },
    mount(w) {
      $('.sheet-body', w).addEventListener('click', e => {
        const b = e.target.closest('[data-x]');
        if (!b) return;
        const item = S.inbox.find(i => i.id === b.dataset.id);
        if (b.dataset.x === 'rates') openRates();
        else if (b.dataset.x === 'del' && item) { S.inbox = S.inbox.filter(i => i !== item); commit(); }
        else if (b.dataset.x === 'rec' && item) {
          // 통화를 아는 알림은 그 통화로 입력창을 채워서 환산은 입력창이 처리
          const known = !!CUR[item.currency];
          const o = known ? fmtCur(item.amountOrig, item.currency) : `${item.currency} ${item.amountOrig.toLocaleString('ko-KR')}`;
          openTxForm(null, {
            type: item.type, cat: item.cat, memo: item.memo, date: item.date, time: hmOf(item.time), inboxId: item.id, refund: !!item.refund,
            cur: known ? item.currency : undefined, amount: known ? item.amountOrig : 0,
            note: `🔔 ${esc(item.app)} 알림 · 원래 금액 <b>${esc(o)}</b>` + (known ? '' : ` — ${esc(S.settings.currency)} 금액으로 입력해 주세요`),
          });
        }
      });
    },
  });
}

/** 인식 기록의 알림 하나로 내역 입력창을 미리 채움 (기록되지 않은 알림을 직접 기록할 때) */
function notifDraft(l) {
  const n = { ...logSource(l), app: l.app, pkg: l.pkg, time: l.time };
  const base = S.settings.currency;
  const p = NP.parse(n);
  const text = `${n.title || ''} ${n.text || ''}`.trim();
  // 결제로 보지 않은 알림도 금액은 찾아서 채움
  const raw = p.ok ? p.amounts : NP.findAmounts(text);
  const amounts = (raw || []).map(a => ({ ...a, currency: a.currency || (DOLLAR_BASES.includes(base) && String(a.raw || '').includes('$') ? base : null) }));
  const hit = amounts.find(a => a.currency === base) || amounts.find(a => CUR[a.currency]) || null;
  const memo = (p.ok ? p.merchant : NP.findMerchant(text, '')) || '';
  return {
    memo: memo.slice(0, 60),
    cat: memo ? NP.guessCategory(memo, 'expense', expTx().sort(sortTx), S.categories.expense, text) : null,
    date: ymd(new Date(l.time)),
    time: hmOf(l.time),
    cur: hit ? hit.currency : base,
    amount: hit ? hit.amount : 0, // 통화를 모르면 비워 두고 직접 입력
    refund: !!(p.ok && p.refund),
    logId: l.id,
    note: `🔔 ${esc(l.app)} 알림 (${fmtTime(l.time)})<br><small>${esc(text.slice(0, 160))}</small>`,
  };
}

const KNOWN_APPS = {
  'com.google.android.gm': 'Gmail',
  'com.kakao.talk': 'KakaoTalk',
  'com.whatsapp': 'WhatsApp',
  'com.realbyteapps.moneymanagerfree': '편한가계부',
};
function blockedAppName(pkg) {
  return (S.settings.notifBlockNames && S.settings.notifBlockNames[pkg])
    || (S.notifLog.find(l => l.pkg === pkg && l.app) || {}).app
    || KNOWN_APPS[pkg]
    || pkg;
}
function openNotifLog() {
  openSheet({
    title: '알림 인식 기록',
    live: true,
    body: () => {
      const blockBar = S.settings.notifBlock.length
        ? `<div class="log-blocked"><span class="muted">무시 중인 앱 (누르면 해제)</span><div class="chips">${
            S.settings.notifBlock.map(p => `<button class="chip sm" data-x="block" data-pkg="${esc(p)}">${esc(blockedAppName(p))} ✕</button>`).join('')
          }</div></div>`
        : '';
      if (!S.notifLog.length) {
        return blockBar + `<p class="empty-sm">아직 인식한 알림이 없어요.<br>${NATIVE ? '금액이 들어 있는 알림이 오면 여기에 표시돼요.' : '안드로이드 앱에서 동작해요.'}</p>`;
      }
      return `<p class="hint">금액이 들어 있는 알림만 최근 ${NOTIF_MAX}건까지 보여요. 결제와 상관없는 앱은 ‘이 앱 무시’로 막을 수 있고, 무시한 앱의 알림은 기록에 쌓이지 않아요. 앱이 업데이트되어 인식 규칙이 바뀌면 ‘다시 인식’으로 예전 알림에도 적용할 수 있어요 (직접 고친 내역은 그대로 둬요).</p>` +
        blockBar +
        '<button class="btn block" data-x="redo">🔄 지금 규칙으로 다시 인식</button>' +
        S.notifLog.map(l => {
          const [label, cls] = NOTIF_STATUS[l.status] || [l.status, 'mute'];
          const blocked = l.pkg && S.settings.notifBlock.includes(l.pkg);
          const linked = l.txId && S.tx.some(t => t.id === l.txId);
          return `<div class="log-item">
            <div class="log-head"><span class="badge ${cls}">${label}</span><b>${esc(l.app)}</b><span class="muted">${fmtTime(l.time)}</span>
              ${l.pkg ? `<button class="chip sm" data-x="block" data-pkg="${esc(l.pkg)}" data-app="${esc(l.app)}">${blocked ? '무시 해제' : '이 앱 무시'}</button>` : ''}</div>
            <div class="log-text">${esc(l.text)}</div>
            ${l.note ? `<div class="log-note">${linked ? `<button class="link-btn" data-act="edit" data-id="${esc(l.txId)}">${esc(l.note)} ›</button>` : esc(l.note)}</div>` : ''}
            ${linked ? '' : `<button class="chip sm log-rec" data-x="rec" data-id="${esc(l.id)}">＋ 내역으로 기록</button>`}
          </div>`;
        }).join('') +
        '<button class="btn block" data-x="clear">인식 기록 지우기</button>';
    },
    mount(w) {
      $('.sheet-body', w).addEventListener('click', e => {
        const b = e.target.closest('[data-x]');
        if (!b) return;
        if (b.dataset.x === 'rec') {
          const l = S.notifLog.find(x => x.id === b.dataset.id);
          if (l) openTxForm(null, notifDraft(l));
        } else if (b.dataset.x === 'block') {
          const pkg = b.dataset.pkg, arr = S.settings.notifBlock, i = arr.indexOf(pkg);
          S.settings.notifBlockNames = S.settings.notifBlockNames || {};
          if (i >= 0) {
            arr.splice(i, 1);
            delete S.settings.notifBlockNames[pkg];
          } else {
            arr.push(pkg);
            if (b.dataset.app) S.settings.notifBlockNames[pkg] = b.dataset.app;
          }
          commit();
          toast(i >= 0 ? '이 앱 알림을 다시 인식해요' : '이 앱 알림은 앞으로 무시해요');
        } else if (b.dataset.x === 'clear') {
          S.notifLog = [];
          commit();
        } else if (b.dataset.x === 'redo') {
          const { fixed, added, cleaned } = reprocessLog();
          diagEv('redo', `새로 ${added}, 고침 ${fixed}, 임시 거래 ${cleaned}`);
          if (fixed || added || cleaned) commit();
          toast(fixed || added || cleaned ? [added && `새로 기록 ${added}건`, fixed && `고침 ${fixed}건`, cleaned && `임시 거래 ${cleaned}건 지움`].filter(Boolean).join(' · ') : '바뀐 내용이 없어요');
        }
      });
    },
  });
}

function openNotifPerm() {
  openSheet({
    title: '알림 접근 권한',
    live: true,
    body: () => {
      const ok = nativeCall('listenerEnabled', false);
      return `<p class="confirm-msg">${ok ? '✅ 권한이 허용되어 있어요. 결제 알림이 오면 자동으로 기록돼요.' : '결제 알림을 읽으려면 <b>알림 접근</b> 권한이 필요해요.'}</p>
        <ol class="steps">
          <li><b>알림 접근 설정 열기</b> → <b>가계부</b>를 켜고 <b>허용</b>을 누르세요.</li>
          <li>스위치가 회색으로 막혀 있거나 <b>‘제한된 설정’</b> 안내가 뜨면: <b>앱 정보 열기</b> → 오른쪽 위 <b>⋮</b> → <b>제한된 설정 허용</b> → 다시 1번.</li>
          <li>가계부로 돌아오면 자동으로 확인돼요.</li>
        </ol>
        <p class="hint">알림 내용은 이 폰 안에서만 처리되고 인터넷으로 보내지 않아요. 금액이 들어 있는 알림만 저장해요.</p>`;
    },
    footer: '<button class="btn grow" data-f="app">앱 정보 열기</button><button class="btn primary grow" data-f="listener">알림 접근 설정 열기</button>',
    mount(w) {
      $('.sheet-foot', w).addEventListener('click', e => {
        const b = e.target.closest('[data-f]');
        if (b) nativeCall(b.dataset.f === 'app' ? 'openAppSettings' : 'openListenerSettings', null);
      });
    },
  });
}

/* ---------- 환율 자동 업데이트 ---------- */
// 보내는 정보는 기준 통화 코드뿐 (예: sgd). 무료·키 없음, 매일 갱신.
const RATE_SOURCES = [
  { name: 'Currency API', url: b => `https://latest.currency-api.pages.dev/v1/currencies/${b.toLowerCase()}.json`, pick: (j, b) => j[b.toLowerCase()] },
  { name: 'Currency API', url: b => `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${b.toLowerCase()}.json`, pick: (j, b) => j[b.toLowerCase()] },
  { name: 'Frankfurter (ECB)', url: b => `https://api.frankfurter.dev/v1/latest?base=${b}`, pick: j => j.rates },
];
const RATES_MAX_AGE = 6 * 3600 * 1000; // 6시간마다 새로
async function fetchRates(base) {
  for (const src of RATE_SOURCES) {
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 10000);
      const res = await fetch(src.url(base), { cache: 'no-store', signal: ctl.signal });
      clearTimeout(timer);
      if (!res.ok) continue;
      const j = await res.json();
      const table = src.pick(j, base) || {};
      const rates = {};
      for (const code of Object.keys(CUR)) {
        const v = Number(table[code.toLowerCase()] ?? table[code]);
        if (code !== base && v > 0 && isFinite(v)) rates[code] = v;
      }
      if (Object.keys(CUR).every(k => k === base || rates[k] > 0)) return { rates, date: String(j.date || '').slice(0, 10), src: src.name };
    } catch (e) {
      /* 다음 출처 시도 */
    }
  }
  return null;
}
let ratesBusy = false;
/** 환율이 오래됐거나 기본 통화가 바뀌었으면 새로 받아옴 */
async function updateRates({ force = false, silent = true } = {}) {
  const base = S.settings.currency;
  const fresh = S.settings.ratesBase === base && Date.now() - (S.settings.ratesAt || 0) < RATES_MAX_AGE;
  if (ratesBusy || (fresh && !force)) return;
  if (navigator.onLine === false) {
    if (!silent) toast('인터넷에 연결되어 있지 않아요');
    return;
  }
  ratesBusy = true;
  for (const s2 of sheets) if (s2.live) s2.refresh();
  const r = await fetchRates(base);
  ratesBusy = false;
  if (!r || S.settings.currency !== base) {
    for (const s2 of sheets) if (s2.live) s2.refresh();
    if (!silent) toast('환율을 받아오지 못했어요');
    return;
  }
  Object.assign(S.settings, { rates: r.rates, ratesBase: base, ratesAt: Date.now(), ratesDate: r.date, ratesSrc: r.src });
  const settled = settleInbox();
  commit();
  window.dispatchEvent(new Event('gagyebu:rates'));
  if (settled) toast(`환율을 받아 확인 필요 알림 ${settled}건을 기록했어요`);
  else if (!silent) toast('환율을 업데이트했어요');
}
/** 환율이 없어서 '확인 필요'에 있던 알림을 환율이 생기면 자동 기록 */
function settleInbox() {
  let n = 0;
  S.inbox = S.inbox.filter(i => {
    const conv = CUR[i.currency] ? toBase(i.amountOrig, i.currency) : null;
    if (conv === null) return true;
    const t = {
      id: uid(), type: 'expense', amount: Math.max(conv, 1 / 10 ** cur().dec), cat: i.cat, date: i.date, time: hmOf(i.time),
      memo: i.memo, method: guessMethod(i.app), created: i.time, auto: 1,
      ocur: i.currency, oamt: i.amountOrig, orate: rateOf(i.currency),
    };
    if (i.refund) t.refund = 1;
    S.tx.push(t);
    n++;
    return false;
  });
  return n;
}

function openRates() {
  openSheet({
    title: '환율',
    live: true,
    body: () => {
      const base = S.settings.currency;
      const ok = S.settings.ratesBase === base && Object.keys(S.settings.rates).length;
      const status = ratesBusy
        ? '⏳ 환율을 받아오는 중…'
        : ok
          ? `마지막 업데이트 ${fmtTime(S.settings.ratesAt)}${S.settings.ratesDate ? ` · 기준일 ${esc(S.settings.ratesDate)}` : ''}${S.settings.ratesSrc ? ` · ${esc(S.settings.ratesSrc)}` : ''}`
          : '아직 환율을 받지 못했어요. 인터넷에 연결되면 자동으로 받아와요.';
      const rows = Object.keys(CUR).filter(k => k !== base).map(k =>
        `<div class="row"><span class="row-icon cur-sym">${esc(CUR[k].sym.trim())}</span><span class="grow">${k} <span class="muted">${esc(CUR[k].name)}</span></span><span class="row-val">${esc(rateText(k))}</span></div>`).join('');
      return `<p class="hint">다른 통화로 입력한 지출과 다른 통화 결제 알림을 이 환율로 ${esc(base)}로 바꿔 기록해요. 인터넷에 연결되어 있으면 앱을 열 때 자동으로 업데이트돼요 (6시간마다).</p>
        <p class="rate-status">${status}</p>
        <div class="card-in list">${rows}</div>`;
    },
    footer: '<button class="btn primary grow" data-f="refresh">지금 업데이트</button>',
    mount(w) {
      $('.sheet-foot', w).addEventListener('click', e => {
        if (e.target.closest('[data-f]')) updateRates({ force: true, silent: false });
      });
    },
  });
}

function openNotifTest() {
  openSheet({
    title: '알림 문구 테스트',
    body: `<p class="hint">받은 결제 알림이나 문자 내용을 붙여 넣으면 어떻게 기록될지 미리 보여 줘요. 실제로 저장되지는 않아요.</p>
      <textarea id="nt-text" class="input area" rows="5" placeholder="예) You spent S$6.50 at Toast Box&#10;예) KB국민카드1234승인 홍*동 12,000원 일시불 11/17 12:34 스타벅스"></textarea>
      <div id="nt-out" class="nt-out"></div>`,
    mount(w) {
      const ta = $('#nt-text', w), out = $('#nt-out', w);
      ta.addEventListener('input', () => {
        const v = ta.value.trim();
        if (!v) { out.innerHTML = ''; return; }
        const keep = S.settings.autoNotif;
        S.settings.autoNotif = true;
        const a = analyzeNotif({ title: '', text: v, app: '테스트', time: Date.now() });
        S.settings.autoNotif = keep;
        if (a.status !== 'saved' && a.status !== 'review') {
          out.innerHTML = `<p class="note">❌ 기록하지 않아요 — ${esc(a.note)}</p>`;
          return;
        }
        const c = catOf(a);
        const amt = a.amount !== null ? (a.refund ? '+' : '') + money(a.amount) + (a.orig ? ` <span class="muted">(${esc(fmtCur(a.orig.oamt, a.orig.ocur))})</span>` : '') : esc(a.hit.raw);
        out.innerHTML = `<table class="nt-table">
          <tr><th>처리</th><td>${a.status === 'saved' ? (a.refund ? '✅ 환불·취소로 기록 (지출에서 빠짐)' : '✅ 자동 기록') : `⚠️ ${esc(a.note)}`}</td></tr>
          <tr><th>금액</th><td>${amt}</td></tr>
          <tr><th>가맹점</th><td>${a.merchantFound ? esc(a.memo) : '<span class="muted">찾지 못함 (앱 이름으로 기록)</span>'}</td></tr>
          <tr><th>카테고리</th><td>${esc(c.icon)} ${esc(c.name)}</td></tr></table>`;
      });
      ta.focus({ preventScroll: true });
    },
  });
}

/* ---------- 앱 업데이트 ---------- */
// 안드로이드 앱: 화면 코드(이 파일들)는 폰에서 바로 업데이트해요. 서명을 확인한 새 코드로 바꿔 끼움 (Ota.java).
// 앱 본체(APK)가 바뀔 때만 PC에서 USB로 설치 (싱가포르는 구글 정책으로 폰에서 받은 APK 설치가 막힘).
const cmpVer = (a, b) => {
  const pa = a.split('.').map(Number), pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};
const hasOta = () => !!NATIVE && typeof NATIVE.otaCheck === 'function';
const OTA_GAP = 30 * 60 * 1000; // 앱으로 돌아올 때 다시 확인하는 간격
const OTA = { state: '', latest: '', at: 0, told: '', usbOpen: false };
function checkOta(force = false) {
  if (!hasOta() || OTA.state === 'checking') return;
  if (!force && Date.now() - OTA.at < OTA_GAP) return;
  OTA.at = Date.now();
  OTA.state = 'checking';
  refreshOta();
  nativeCall('otaCheck', null);
}
/** Ota.java 가 확인을 마치면 부름: {state: latest|ready|native|bad|error, latest} */
window.__gagyebuOta = json => {
  let r = {};
  try { r = JSON.parse(json) || {}; } catch {}
  OTA.state = r.state || 'error';
  OTA.latest = r.latest || '';
  if (OTA.state === 'ready' && OTA.told !== OTA.latest) {
    OTA.told = OTA.latest;
    if (!sheets.some(s => s.ota)) toast(`새 버전 v${OTA.latest}을 받았어요`, { label: '지금 적용', fn: applyOta });
  }
  refreshOta();
};
function refreshOta() {
  if (UI.tab === 'settings') render();
  for (const s of sheets) if (s.ota) s.refresh();
}
function applyOta() {
  save();
  if (nativeCall('otaApply', false)) return; // 화면이 새 버전으로 다시 열림
  OTA.state = '';
  toast('적용할 새 버전이 없어요. 다시 확인해 주세요.');
  refreshOta();
}
const otaLabel = () => (OTA.state === 'ready' ? '새 버전 받음' : `v${APP_VERSION}`);

function usbSteps() {
  return `<ol class="steps">
        <li>폰: 설정 → 개발자 옵션 → <b>USB 디버깅</b> 켜기<br><small class="muted">개발자 옵션이 없으면 휴대전화 정보 → 소프트웨어 정보 → 빌드번호를 7번 누르기</small></li>
        <li>폰: 설정 → 보안 및 개인정보 보호 → <b>자동 차단</b>이 켜져 있으면 잠시 끄기</li>
        <li>USB 케이블로 PC에 연결 → 폰에 뜨는 <b>USB 디버깅 허용</b> 누르기</li>
        <li>PC에서 APK를 받아 설치: <code>adb install -r gagyebu.apk</code></li>
        <li>설치가 끝나면 자동 차단은 다시 켜고, USB 디버깅은 꺼도 돼요</li>
      </ol>
      <p class="hint">APK 파일 (PC에서 받기): <code>${esc(APK_URL)}</code></p>`;
}
/** 공개 사이트의 최신 버전 번호 확인 (내 GitHub Pages 주소만 요청) — 바로 업데이트가 없는 옛 앱 본체용 */
async function checkLatest(el) {
  try {
    const res = await fetch(APK_URL.replace('gagyebu.apk', 'app.js'), { cache: 'no-store' });
    const m = (await res.text()).match(/APP_VERSION = '([\d.]+)'/);
    if (!m) throw new Error('no version');
    const latest = m[1];
    el.innerHTML = cmpVer(latest, APP_VERSION) > 0
      ? `<b>새 버전 v${esc(latest)}이 있어요.</b> 아래 방법으로 업데이트하세요.`
      : `최신 버전이에요 (공개 버전 v${esc(latest)})`;
  } catch (e) {
    el.textContent = '최신 버전을 확인하지 못했어요 (인터넷 연결 확인)';
  }
}
function openUpdateGuide() {
  if (hasOta()) return openOta();
  const native = !!NATIVE;
  openSheet({
    title: native ? '앱 업데이트' : '안드로이드 앱 설치',
    body: `${native ? `<p class="confirm-msg">사용 중인 버전 <b>v${APP_VERSION}</b><br><span id="up-latest" class="muted">최신 버전 확인 중…</span></p>` : ''}
      <p class="note">싱가포르에서는 구글 정책 때문에 폰에서 직접 내려받은 APK 설치가 막혀요. <b>PC에 USB로 연결해서 설치</b>해 주세요.${native ? ' 같은 서명이라 덮어쓰기 설치되고 기록은 그대로 남아요.' : ''}</p>
      ${usbSteps()}
      ${native ? '' : '<p class="hint">설치한 뒤 이 웹앱에서 <b>백업 파일 저장</b> → 앱에서 <b>백업에서 복원</b>으로 기록을 옮기세요. 그 뒤로는 앱 안에서 바로 업데이트돼요.</p>'}`,
    mount(w) {
      if (native) checkLatest($('#up-latest', w));
    },
  });
}
function openOta() {
  const s = openSheet({
    title: '앱 업데이트',
    body: () => {
      let st = {};
      try { st = JSON.parse(nativeCall('otaStatus', '{}')) || {}; } catch {}
      const v = esc(OTA.latest);
      const [line, btn] = {
        checking: ['⏳ 새 버전을 확인하는 중…', 'wait'],
        latest: ['✅ 최신 버전이에요', 'check'],
        ready: [`🎁 새 버전 <b>v${v}</b>을 받아 두었어요`, 'apply'],
        native: [`새 버전 <b>v${v}</b>은 앱 본체도 바뀌어서 아래 <b>PC 연결(USB) 설치</b>가 필요해요`, 'check'],
        bad: [`새 버전 v${v}은 건너뛰었어요 (제대로 열리지 않았거나 되돌린 버전). 다음 버전을 기다려 주세요.`, 'check'],
        error: ['새 버전을 확인하지 못했어요 (인터넷 연결 확인)', 'check'],
      }[OTA.state] || ['', 'check'];
      const nat = nativeCall('version', '');
      const label = { wait: '확인 중…', check: '업데이트 확인', apply: '지금 적용하기' }[btn];
      return `<p class="confirm-msg">사용 중인 버전 <b>v${APP_VERSION}</b>${nat && nat !== APP_VERSION ? ` <small>(앱 본체 v${esc(nat)})</small>` : ''}${line ? `<br><span class="muted">${line}</span>` : ''}</p>
        <button class="btn ${btn === 'apply' ? 'primary' : ''} block" data-u="${btn}" ${btn === 'wait' ? 'disabled' : ''}>${label}</button>
        <p class="hint">화면, 알림 인식, 카테고리 같은 대부분의 변경은 여기서 바로 업데이트돼요. 앱을 열 때 자동으로 확인해서 받아 두고, 다음에 앱으로 돌아올 때 적용돼요. 기록은 그대로 남아요. 내 GitHub Pages에서 받은 파일 중 서명이 확인된 것만 써요.</p>
        <details class="usb" ${OTA.usbOpen || OTA.state === 'native' ? 'open' : ''}><summary>PC 연결(USB)로 설치하기</summary>
          <p class="hint">앱 본체가 바뀌는 업데이트에만 필요해요 (드물어요). 싱가포르에서는 폰에서 내려받은 APK 설치가 막혀 있어요.</p>
          ${usbSteps()}
        </details>
        ${st.served ? `<button class="btn ghost danger-ink block" data-u="reset">처음 설치한 버전${st.builtIn ? ` v${esc(st.builtIn)}` : ''}으로 되돌리기</button>` : ''}`;
    },
    mount(w) {
      w.addEventListener('toggle', e => { if (e.target.matches?.('details.usb')) OTA.usbOpen = e.target.open; }, true);
      $('.sheet-body', w).addEventListener('click', async e => {
        const b = e.target.closest('[data-u]');
        if (!b) return;
        const u = b.dataset.u;
        if (u === 'check') checkOta(true);
        else if (u === 'apply') applyOta();
        else if (u === 'reset' && (await confirmBox('받은 업데이트를 지우고 처음 설치한 버전으로 되돌릴까요? 기록은 그대로 남아요.', { ok: '되돌리기', danger: true }))) {
          save();
          nativeCall('otaReset', null);
        }
      });
      if (OTA.state !== 'ready') checkOta(true);
    },
  });
  s.ota = true;
}

/* ================= 분석용 로그 보내기 ================= */
/** 알림 문구에서 개인정보를 가림: 계좌·카드 번호, 잔액, ○○님 이름, 이메일, 전화번호, 긴 번호. 금액·가맹점은 남김 */
function maskText(s) {
  return String(s || '')
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '***@***')
    .replace(/\d+\*+\d+/g, '***')
    .replace(/\b\d{3,6}(?:-[\d*]{2,8}){1,3}\**/g, '***-***') // 1002-140-467*** 같은 계좌번호
    .replace(/(잔액|잔고|누적|avail(?:able)?\s*bal(?:ance)?|bal(?:ance)?)(\s*[:：]?\s*(?:S\$|SGD|KRW|US\$|USD|₩|\$)?\s*)[\d,]+(?:\.\d+)?/gi, '$1$2***')
    .replace(/(ending(?:\s+(?:in|with))?|끝자리)\s*[A-Z0-9]{3,5}\b/gi, '$1 ****')
    .replace(/\b(Visa|Mastercard|AMEX|JCB|UnionPay|Discover)\s+\d{4}\b/gi, '$1 ****')
    .replace(/(•{2,}|\*{2,})\d{3,4}/g, '$1****')
    .replace(/\(\d{4}\)/g, '(****)')
    .replace(/[가-힣A-Za-z]\*[가-힣A-Za-z]님/g, '○*○님')
    .replace(/[가-힣]{2,4}님/g, '○○님')
    .replace(/\b([Hh]i|[Hh]ello|[Dd]ear)\s+[^\s,!.]+(?:\s+[A-Z가-힣][A-Za-z가-힣-]*){0,2}/g, '$1 ○○○') // 인사말 속 이름 (성 포함)
    .replace(/안녕하세요\s+[^\s,!.]+/g, '안녕하세요 ○○○')
    .replace(/(\bto\s+)[^(\n]{2,40}?(\s+\(Mobile\s+ending\b)/gi, '$1○○○$2') // PayNow 개인 수취인 이름 (UEN 가맹점은 남김)
    .replace(/((?:Passenger|Driver|Recipient|Customer)(?:'s)?\s+Name\s*[:：\n]\s*)[^\n]+/gi, '$1○○○')
    .replace(/[가-힣]{2,4}(\s*→)/g, '○○○$1') // 보낸 사람 → 받는 곳
    .replace(/(→\s*)(?![가-힣]*(?:통장|계좌))[가-힣]{2,4}/g, '$1○○○') // 송금 받는 사람 (통장 이름은 남김)
    .replace(/-[가-힣]{2,4}-/g, '-○○○-') // 114회-이름-청약
    .replace(/(\*\*\*\s+)\S+(\s+\S*입금)/g, '$1○○○$2') // 계좌 입금의 보낸 사람 (KB: *** 이름 전자금융입금)
    .replace(/\b(using|PIN|passcode|code)\s*[:：]?\s*\d{4,8}\b/gi, '$1 ******')
    .replace(/\b(Singapore\s+|S)\d{6}\b/g, '$1******')
    .replace(/\b01[016789][\s-]?\d{3,4}[\s-]?\d{4}\b/g, '010-****-****')
    .replace(/\b0\d{1,2}-\d{3,4}-\d{4}\b/g, '0**-****-****')
    .replace(/(\+65[\s-]?)?\b[3689]\d{3}[\s-]?\d{4}\b/g, '****-****')
    .replace(/\d{9,}/g, m => '#'.repeat(m.length));
}
/** 채팅 앱 알림은 제목이 보낸 사람 이름 */
const CHAT_APP = /kakao\.talk|whatsapp|telegram|jp\.naver\.line|facebook\.orca|instagram|discord/;
function buildDiag(mask) {
  let native = null;
  try { native = JSON.parse(nativeCall('diagNative', '') || 'null'); } catch {}
  const mt = s => (mask ? maskText(s) : s);
  const notifLog = S.notifLog.map(l => {
    const chat = mask && CHAT_APP.test(l.pkg || '');
    const src = l.src ? { title: chat ? '(보낸 사람)' : mt(l.src.title), text: mt(l.src.text) } : undefined;
    return { ...l, text: chat ? `(보낸 사람) · ${mt((l.src && l.src.text) || '')}` : mt(l.text), src };
  });
  const hideDetail = o => ({ ...o, detail: o.detail ? (mask ? `(${o.detail.length}자)` : o.detail) : undefined });
  return JSON.stringify({
    app: 'gagyebu-diag', format: 1, exported: new Date().toISOString(), tzOffsetMin: -new Date().getTimezoneOffset(), masked: !!mask,
    web: { version: APP_VERSION, minNative: MIN_NATIVE, ua: navigator.userAgent, storageChars: (localStorage.getItem(STORE_KEY) || '').length },
    native,
    settings: S.settings,
    categories: S.categories,
    methods: S.methods,
    tags: S.tags,
    counts: { tx: S.tx.length, notifLog: S.notifLog.length, inbox: S.inbox.length, recurring: S.recurring.length },
    notifLog,
    inbox: S.inbox,
    tx: S.tx.map(hideDetail),
    recurring: S.recurring.map(hideDetail),
    events: diagEvents(),
  }, null, 1);
}
function openDiag() {
  openSheet({
    title: '분석용 로그 보내기',
    body: `<p class="confirm-msg">인식 기록·내역·앱 상태를 파일 하나로 묶어요. OneDrive 등에 올리면 PC에서 열어 알림 인식이나 앱 동작을 분석해 업데이트에 쓸 수 있어요.</p>
      <label class="check"><input type="checkbox" id="d-mask" checked>
        <span><b>개인정보 가리기</b><small>계좌·카드 번호, 잔액, ○○님 같은 이름, 이메일·전화번호, 채팅 보낸 사람, 상세 글을 가려요. 금액·가맹점·메모는 남아요. 문구 속 다른 이름은 다 가려지지 않을 수 있어요.</small></span></label>
      <ul class="steps">
        <li>인식 기록 ${S.notifLog.length}건 · 내역 ${S.tx.length}건 · 확인 필요 ${S.inbox.length}건</li>
        <li>앱 상태: ${NATIVE ? (typeof NATIVE.diagNative === 'function' ? '알림 연결, 앱이 꺼진 시각·이유, 지킴이 작업 기록' : '앱 본체가 예전 버전이라 알림 연결·꺼진 기록은 빠져요 (v1.6.0 이상 필요)') : '웹앱이라 화면 쪽 기록만'}</li>
        <li>화면 기록: 앱 열기·알림 처리·오류 ${diagEvents().length}건</li>
      </ul>
      <p class="hint">${NATIVE ? '다운로드/가계부 폴더에도 저장돼요. ' : ''}보내기를 누르면 공유 창에서 고른 곳으로만 나가요. PC에서 보려면 NTU 계정 OneDrive의 <b>Claude_OneDrive/가계부-분석</b> 폴더에 올려 주세요.</p>`,
    footer: '<button class="btn grow" data-f="save">파일로 저장</button><button class="btn primary grow" data-f="share">보내기</button>',
    mount(w) {
      $('.sheet-foot', w).addEventListener('click', async e => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        const mask = $('#d-mask', w).checked;
        const d = new Date();
        const name = `gagyebu-diag-${todayStr()}-${pad(d.getHours())}${pad(d.getMinutes())}${mask ? '' : '-raw'}.json`;
        const json = buildDiag(mask);
        diagEv('diag', `${b.dataset.f} ${mask ? 'masked' : 'raw'} ${json.length}자`);
        if (NATIVE) {
          if (nativeSaveFile(name, 'application/json', json, b.dataset.f === 'share') && b.dataset.f === 'save') toast('다운로드/가계부 폴더에 저장했어요');
          return;
        }
        const file = new File([json], name, { type: 'application/json' });
        if (b.dataset.f === 'share' && navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: '가계부 분석용 로그' }); } catch (err) { if (err.name !== 'AbortError') toast('공유하지 못했어요'); }
          return;
        }
        downloadBlob(new Blob([json], { type: 'application/json' }), name);
        toast('다운로드 폴더에 저장했어요');
      });
    },
  });
}

/* ================= 백업 / 복원 ================= */
const backupName = ext => `gagyebu-backup-${todayStr()}.${ext}`;
const backupJson = () => JSON.stringify({ app: 'gagyebu', version: APP_VERSION, exported: new Date().toISOString(), data: S });
function markBackup() {
  S.settings.lastBackup = Date.now();
  commit();
}
function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}
/** 안드로이드 앱에서는 WebView가 파일 다운로드를 못 해서 네이티브로 저장/공유 */
function nativeSaveFile(name, mime, content, share) {
  const r = nativeCall('saveFile', 'error', name, mime, content, !!share);
  if (r !== 'ok') toast('파일을 저장하지 못했어요');
  return r === 'ok';
}
function backupSave() {
  if (NATIVE) {
    if (nativeSaveFile(backupName('json'), 'application/json', backupJson(), false)) {
      markBackup();
      toast('다운로드/가계부 폴더에 저장했어요');
    }
    return;
  }
  downloadBlob(new Blob([backupJson()], { type: 'application/json' }), backupName('json'));
  markBackup();
  toast('백업 파일을 다운로드 폴더에 저장했어요');
}
async function backupShare() {
  if (NATIVE) {
    if (nativeSaveFile(backupName('json'), 'application/json', backupJson(), true)) markBackup();
    return;
  }
  const json = backupJson();
  const files = [
    new File([json], backupName('json'), { type: 'application/json' }),
    new File([json], backupName('txt'), { type: 'text/plain' }),
  ];
  for (const file of files) {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file], title: '가계부 백업' });
        markBackup();
      } catch (e) {
        if (e.name !== 'AbortError') toast('공유하지 못했어요');
      }
      return;
    }
  }
  backupSave(); // 공유 기능이 없으면 파일 저장
}
function exportCsv() {
  const safe = v => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = "'" + s; // 엑셀 수식 실행 방지
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [['날짜', '시간', '카테고리', `금액(${S.settings.currency})`, '결제수단', '메모', '상세', '원래 통화', '원래 금액', '반복', '알림 자동', '환불', '합계 제외']];
  const list = expTx().sort((a, b) => a.date.localeCompare(b.date) || (a.created || 0) - (b.created || 0));
  for (const t of list) rows.push([t.date, t.time || '', catOf(t).name, signed(t), t.method, t.memo, t.detail || '', t.ocur || '', t.ocur ? (t.refund ? -t.oamt : t.oamt) : '', t.rid ? 'Y' : '', t.auto ? 'Y' : '', t.refund ? 'Y' : '', t.excl ? 'Y' : '']);
  const csv = '﻿' + rows.map(r => r.map((v, i) => (i === 3 || i === 8 ? String(v) : safe(v))).join(',')).join('\r\n');
  if (NATIVE) {
    if (nativeSaveFile(`가계부_${todayStr()}.csv`, 'text/csv', csv, false)) toast(`다운로드/가계부 폴더에 CSV 저장 (${list.length}건)`);
    return;
  }
  downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `가계부_${todayStr()}.csv`);
  toast(`CSV 파일 저장 (${list.length}건)`);
}
$('#file-in').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let data;
  try {
    const j = JSON.parse(await file.text());
    if (j && j.app === 'gagyebu-import') { openImport(j); return; }
    data = j && j.app === 'gagyebu' ? j.data : j;
    if (!data || !Array.isArray(data.tx)) throw new Error('bad format');
  } catch {
    toast('가계부 백업 파일이 아니에요');
    return;
  }
  const ok = await confirmBox(
    `백업 파일의 내역 <b>${data.tx.length}건</b>으로 현재 데이터를 교체할까요?<br><small>지금 있는 내역 ${S.tx.length}건은 사라져요.</small>`,
    { ok: '복원' });
  if (!ok) return;
  S = migrate(data);
  runRecurring();
  commit();
  toast(`복원했어요 · 내역 ${S.tx.length}건`);
});
/* ================= 내역 가져오기 (다른 가계부에서 옮긴 파일) ================= */
// 파일: { app: 'gagyebu-import', source, base: 'SGD', categories: [{id,name,icon}], tx: [{id,date,time,amount,cat,memo,…}] }
/** 가져온 내역의 id 앞부분: 같은 파일을 다시 골라도 두 번 들어가지 않고, 한꺼번에 지울 수도 있음 */
const IMP = 'imp-';
const isImported = t => t.id.startsWith(IMP);
/** 같은 지출이 하루 이틀 뒤에 적힌 경우까지 같은 것으로 봄 */
const IMP_DAYS = 2;
/**
 * 앱에 없는 내역만 골라냄 (데이터는 바꾸지 않음). 앱에 이미 있는 기록은 그대로 두고 파일 쪽을 건너뜀.
 * 같은 지출: 통화·금액이 같고 날짜가 같은 것 → 하루 → 이틀 차이 순으로 한 건씩 짝지음.
 * 앱에 같은 날 같은 카테고리 두 건으로 나눠 적힌 합도 같은 것으로 봄 (두 번에 나눠 낸 경우).
 */
function planImport(j) {
  const cats = [...S.categories.expense], newCats = [], catMap = new Map();
  for (const c of Array.isArray(j.categories) ? j.categories : []) {
    if (!c || !c.id || !c.name) continue;
    const have = cats.find(x => x.id === String(c.id)) || cats.find(x => x.name === c.name);
    if (have) { catMap.set(String(c.id), have.id); continue; }
    const add = { id: String(c.id).slice(0, 40), name: String(c.name).slice(0, 12), icon: String(c.icon || '📦').slice(0, 8) };
    newCats.push(add);
    cats.push(add);
  }
  const etc = (cats.find(c => c.name === '기타') || cats[cats.length - 1]).id;
  const catId = id => { const k = catMap.get(id) || id; return cats.some(c => c.id === k) ? k : etc; };
  // 백업 복원과 같은 정리를 거쳐 앱이 쓰는 모양으로
  const file = migrate({ settings: S.settings, categories: S.categories, tx: j.tx }).tx
    .filter(t => t.type === 'expense').map(t => ({ ...t, id: IMP + t.id, cat: catId(t.cat) }));
  const payKey = t => `${t.refund ? 1 : 0}|${t.ocur || S.settings.currency}|${(t.ocur ? t.oamt : t.amount).toFixed(2)}`;
  const dayNo = t => Math.round(parseYmd(t.date).getTime() / 864e5);
  const have = new Set(S.tx.map(t => t.id)), mine = expTx().filter(t => !isImported(t)), byPay = new Map(), used = new Set();
  for (const t of mine) byPay.set(payKey(t), [...(byPay.get(payKey(t)) || []), t]);
  const again = file.filter(t => have.has(t.id)), same = [];
  let rest = file.filter(t => !have.has(t.id));
  for (let gap = 0; gap <= IMP_DAYS; gap++) {
    // 같은 금액이 여럿이면 시각이 가까운 것끼리 먼저
    const pairs = rest.flatMap(t => (byPay.get(payKey(t)) || []).filter(o => !used.has(o.id) && Math.abs(dayNo(o) - dayNo(t)) === gap)
      .map(o => ({ t, o, far: Math.abs(txTs(o) - txTs(t)) }))).sort((x, y) => x.far - y.far);
    const done = new Set();
    for (const { t, o } of pairs) {
      if (done.has(t.id) || used.has(o.id)) continue;
      done.add(t.id);
      used.add(o.id);
      same.push({ t, own: [o] });
    }
    rest = rest.filter(t => !done.has(t.id));
  }
  const add = rest.filter(t => {
    const day = mine.filter(x => !used.has(x.id) && x.date === t.date && x.cat === t.cat && !!x.refund === !!t.refund && (x.ocur || '') === (t.ocur || ''));
    const val = x => (x.ocur ? x.oamt : x.amount);
    for (let a = 0; a < day.length; a++) for (let b = a + 1; b < day.length; b++) {
      if (Math.abs(val(day[a]) + val(day[b]) - val(t)) >= 0.005) continue;
      used.add(day[a].id);
      used.add(day[b].id);
      same.push({ t, own: [day[a], day[b]] });
      return false;
    }
    return true;
  });
  return { add, same, again, newCats, usedCats: newCats.filter(c => add.some(t => t.cat === c.id)), catsAfter: cats };
}
function openImport(j) {
  const base = String(j.base || '');
  if (!Array.isArray(j.tx) || !j.tx.length) { toast('가져올 내역이 없는 파일이에요'); return; }
  if (base !== S.settings.currency) { toast(`기본 통화를 ${CUR[base] ? base : 'SGD'}로 바꾼 뒤 가져와 주세요`); return; }
  const p = planImport(j), all = [...p.add, ...p.same.map(x => x.t), ...p.again].map(t => t.date).sort();
  const ymText = d => `${d.slice(0, 4)}년 ${Number(d.slice(5, 7))}월`;
  const catName = t => (p.catsAfter.find(c => c.id === t.cat) || {}).name || '';
  const row = (t, extra = '') => `<li><span class="imp-d">${esc(mdw(t.date))}</span><span class="imp-m">${esc(t.memo || catName(t))}${extra || t.memo ? `<small>${extra || esc(catName(t))}</small>` : ''}</span><b>${esc(t.ocur ? fmtCur(t.oamt, t.ocur) : money(t.amount))}</b></li>`;
  // 앱에 이미 기록이 있는 달은 무엇이 더해지는지 하나씩 볼 수 있게
  const months = [...new Set(p.add.map(t => ymOf(t.date)))].filter(m => txOfMonth(m).some(t => !isImported(t))).sort();
  const odd = p.same.filter(x => x.own.length > 1 || x.own[0].date !== x.t.date);
  openSheet({
    title: '내역 가져오기',
    body: `<p class="confirm-msg"><b>${esc(String(j.source || '다른 가계부').slice(0, 40))}</b> · ${ymText(all[0])} ~ ${ymText(all[all.length - 1])} · ${all.length.toLocaleString('ko-KR')}건</p>
      <div class="card-in list">
        <div class="row"><span class="grow">새로 추가</span><b>${p.add.length.toLocaleString('ko-KR')}건 · ${money(sums(p.add).exp)}</b></div>
        <div class="row"><span class="grow">이미 앱에 있어서 건너뜀</span><b>${p.same.length.toLocaleString('ko-KR')}건</b></div>
        ${p.again.length ? `<div class="row"><span class="grow">전에 가져온 것</span><b>${p.again.length.toLocaleString('ko-KR')}건</b></div>` : ''}
        ${p.usedCats.length ? `<div class="row"><span class="grow">새 카테고리</span><b>${p.usedCats.map(c => `${esc(c.icon)} ${esc(c.name)}`).join(', ')}</b></div>` : ''}
      </div>
      ${months.map(m => {
        const now = txOfMonth(m), plus = p.add.filter(t => ymOf(t.date) === m).sort(sortTx);
        return `<details class="usb"><summary>${monthLabel(m)}: 지금 ${now.length}건에 ${plus.length}건 추가</summary>
          <p class="hint">월 지출 ${money(sums(now).exp)} → ${money(sums(now).exp + sums(plus).exp)}. 지금 앱에 있는 기록은 바뀌지 않아요.</p>
          <ul class="imp-list">${plus.map(t => row(t)).join('')}</ul></details>`;
      }).join('')}
      ${odd.length ? `<details class="usb"><summary>날짜·건수는 다르지만 같은 것 ${odd.length}건</summary>
        <ul class="imp-list">${odd.map(x => row(x.t, `앱: ${x.own.map(o => `${esc(mdw(o.date))} ${esc(o.memo || catOf(o).name)}`).join(' + ')}`)).join('')}</ul></details>` : ''}
      <p class="hint">가져오기 전에 지금 데이터를 백업 파일로 먼저 저장해요. 가져온 내역은 설정 → 내역 가져오기에서 한꺼번에 지울 수도 있어요.</p>`,
    footer: `<button class="btn grow" data-f="no">취소</button><button class="btn primary grow" data-f="ok" ${p.add.length ? '' : 'disabled'}>${p.add.length.toLocaleString('ko-KR')}건 가져오기</button>`,
    mount(w) {
      $('.sheet-foot', w).addEventListener('click', e => {
        const b = e.target.closest('[data-f]');
        if (!b) return;
        if (b.dataset.f === 'ok' && !applyImport(p)) return;
        closeSheet();
      });
    },
  });
}
/** 백업을 저장한 뒤 내역을 더함. 저장 공간이 모자라면 원래대로 되돌림 */
function applyImport(p) {
  const name = `gagyebu-backup-${todayStr()}-before-import.json`;
  if (NATIVE) { if (!nativeSaveFile(name, 'application/json', backupJson(), false)) return false; }
  else downloadBlob(new Blob([backupJson()], { type: 'application/json' }), name);
  const tx = S.tx, cats = S.categories.expense, at = cats.findIndex(c => c.name === '기타');
  S.tx = [...tx, ...p.add];
  S.categories.expense = [...cats];
  S.categories.expense.splice(at < 0 ? cats.length : at, 0, ...p.usedCats);
  S.settings.lastBackup = Date.now();
  if (!save()) {
    S.tx = tx;
    S.categories.expense = cats;
    save();
    return false;
  }
  diagEv('import', `추가 ${p.add.length}, 건너뜀 ${p.same.length}, 전에 가져온 것 ${p.again.length}`);
  commit();
  const ids = new Set(p.add.map(t => t.id));
  toast(`${p.add.length.toLocaleString('ko-KR')}건을 가져왔어요`, { label: '되돌리기', fn: () => { removeImported(t => ids.has(t.id), p.usedCats); toast('가져오기를 되돌렸어요'); } });
  return true;
}
/** 가져온 내역을 지움. 함께 만든 카테고리는 더 쓰는 내역이 없을 때만 지움 */
function removeImported(pick, cats = []) {
  S.tx = S.tx.filter(t => !(isImported(t) && pick(t)));
  S.categories.expense = S.categories.expense.filter(c => !cats.some(x => x.id === c.id) || [...S.tx, ...S.recurring].some(t => t.cat === c.id));
  commit();
}
async function openImportMenu() {
  const n = S.tx.filter(isImported).length;
  if (!n) { $('#file-in').click(); return; }
  openSheet({
    title: '내역 가져오기',
    body: `<p class="confirm-msg">가져온 내역이 <b>${n.toLocaleString('ko-KR')}건</b> 있어요. 새 파일을 고르면 아직 없는 내역만 더해요.</p>
      <button class="btn block danger-ink" data-x="del">가져온 내역 ${n.toLocaleString('ko-KR')}건 지우기</button>
      <p class="hint">직접 적거나 알림으로 기록한 내역은 지워지지 않아요.</p>`,
    footer: '<button class="btn primary grow" data-x="pick">파일 고르기</button>',
    mount(w) {
      w.addEventListener('click', async e => {
        const b = e.target.closest('[data-x]');
        if (!b) return;
        if (b.dataset.x === 'pick') { closeSheet(); $('#file-in').click(); return; }
        const ok = await confirmBox(`가져온 내역 <b>${n.toLocaleString('ko-KR')}건</b>을 지울까요?<br><small>가져온 뒤 고친 내용도 함께 사라져요.</small>`, { ok: '지우기', danger: true });
        if (!ok) return;
        removeImported(() => true);
        closeSheet();
        toast('가져온 내역을 지웠어요');
      });
    },
  });
}
async function resetAll() {
  const ok = await confirmBox('모든 내역·카테고리·반복 설정이 삭제돼요.<br><b>되돌릴 수 없으니</b> 먼저 백업해 두는 것을 권장해요.', { ok: '전체 삭제', danger: true });
  if (!ok) return;
  const theme = S.settings.theme, currency = S.settings.currency;
  S = defaultState();
  Object.assign(S.settings, { theme, currency });
  commit();
  toast('모든 데이터를 삭제했어요');
}

/* ================= 이벤트 ================= */
function shiftMonth(n) {
  UI.month = addMonths(UI.month, n);
  render();
  const v = $('#view');
  v.classList.remove('anim');
  void v.offsetWidth;
  v.classList.add('anim');
}

const ACT = {
  tab: v => {
    if (UI.searchOpen) { UI.tab = v; history.back(); return; }
    UI.tab = v;
    render();
    window.scrollTo(0, 0);
  },
  prev: () => shiftMonth(-1),
  next: () => shiftMonth(1),
  thisMonth: () => { UI.month = ymOf(todayStr()); UI.selDay = todayStr(); render(); },
  monthpick: openMonthPicker,
  search: () => {
    UI.searchOpen = true;
    UI.query = '';
    UI.searchExcl = false;
    history.pushState({ search: 1 }, '');
    render();
    $('#q').focus();
  },
  searchClose: () => history.back(),
  add: () => openTxForm(null),
  edit: (v, el) => { const t = S.tx.find(x => x.id === el.dataset.id); if (t) openTxForm(t); },
  day: v => { UI.selDay = v; render(); },
  month: v => { UI.month = v; render(); },
  catdetail: (v, el) => openCatDetail('expense', el.dataset.id, UI.month),
  excldetail: () => openExclDetail(UI.month),
  currency: openCurrency,
  theme: v => { S.settings.theme = v; commit(); },
  cats: openCatManager,
  methods: openMethods,
  tags: openTags,
  recurring: openRecurring,
  backupShare,
  backupSave,
  diag: openDiag,
  restore: () => $('#file-in').click(),
  importTx: openImportMenu,
  searchExcl: () => { UI.searchExcl = !UI.searchExcl; UI.searchMax = SEARCH_PAGE; $('#view').innerHTML = viewSearch(); },
  searchMore: () => { UI.searchMax = (UI.searchMax || SEARCH_PAGE) + SEARCH_PAGE; $('#view').innerHTML = viewSearch(); },
  csv: exportCsv,
  reset: resetAll,
  inbox: openInbox,
  notifLog: openNotifLog,
  notifPerm: openNotifPerm,
  notifFix: () => {
    nativeCall('reconnectListener', null);
    toast('알림 연결을 다시 하는 중이에요 (10초쯤 걸려요)');
    setTimeout(render, 12000);
  },
  notifTest: openNotifTest,
  rates: openRates,
  tempDelete: () => {
    S.settings.tempDelete = !S.settings.tempDelete;
    commit();
    toast(S.settings.tempDelete ? '결제 직후 전액 취소된 임시 거래는 기록하지 않아요' : '임시 거래도 결제와 환불로 모두 기록해요');
  },
  autoNotif: () => {
    S.settings.autoNotif = !S.settings.autoNotif;
    commit();
    if (S.settings.autoNotif && !nativeCall('listenerEnabled', true)) openNotifPerm();
  },
  appUpdate: openUpdateGuide,
  install: async () => {
    if (!deferredInstall) return;
    deferredInstall.prompt();
    await deferredInstall.userChoice.catch(() => {});
    deferredInstall = null;
    render();
  },
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = ACT[el.dataset.act];
  if (fn) fn(el.dataset.v, el, e);
});

/* 좌우 스와이프로 월 이동 */
(() => {
  let sx = 0, sy = 0, st = 0;
  const view = $('#view');
  view.addEventListener('touchstart', e => {
    const t = e.touches[0];
    sx = t.clientX; sy = t.clientY; st = Date.now();
  }, { passive: true });
  view.addEventListener('touchend', e => {
    if (UI.searchOpen || UI.tab === 'settings' || sheets.length) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - sx, dy = t.clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dy) < 45 && Date.now() - st < 600) shiftMonth(dx < 0 ? 1 : -1);
  }, { passive: true });
})();

window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  deferredInstall = e;
  if (UI.tab === 'settings') render();
});
window.addEventListener('appinstalled', () => { deferredInstall = null; toast('홈 화면에 설치했어요'); });

/* 앱으로 돌아올 때 날짜가 바뀌었으면 반복 내역 반영 */
let lastDay = todayStr();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  // 받아 둔 새 버전은 앱으로 돌아올 때 적용 (열어 둔 창이 없을 때만)
  if (OTA.state === 'ready' && !sheets.length) { applyOta(); return; }
  checkOta();
  updateRates();
  const n = runRecurring();
  if (n || todayStr() !== lastDay) {
    if (UI.month === ymOf(lastDay)) UI.month = ymOf(todayStr());
    lastDay = todayStr();
    render();
    if (n) toast(`반복 내역 ${n}건을 자동으로 기록했어요`);
  }
});
/* 다른 탭에서 데이터가 바뀌면 다시 불러오기 */
window.addEventListener('online', () => updateRates());
window.addEventListener('storage', e => {
  if (e.key === STORE_KEY) { S = load(); render(); }
});

/* ================= 시작 ================= */
(function init() {
  if (history.state && (history.state.sheet || history.state.search)) history.replaceState(null, '');
  const added = runRecurring();
  updateRates();
  render();
  if (added) toast(`반복 내역 ${added}건을 자동으로 기록했어요`);
  let lastVer = null;
  try { lastVer = localStorage.getItem('gagyebu.ver'); localStorage.setItem('gagyebu.ver', APP_VERSION); } catch {}
  if (lastVer && cmpVer(APP_VERSION, lastVer) > 0 && !added) toast(`v${APP_VERSION}로 업데이트했어요`);
  diagEv('open', `v${APP_VERSION}${NATIVE ? ` · 본체 ${nativeCall('version', '?')} · 알림 ${nativeCall('listenerEnabled', false) ? (nativeCall('listenerConnected', null) === false ? '끊김' : '연결') : '권한 없음'}` : ' · 웹앱'}${lastVer && lastVer !== APP_VERSION ? ` (이전 v${lastVer})` : ''}`);
  const params = new URLSearchParams(location.search);
  const add = params.get('add');
  if (params.has('add') || params.has('source')) history.replaceState(null, '', location.pathname);
  if (add === 'expense') openTxForm(null);
  if (NATIVE) {
    pullNative();
    // 앱 첫 실행 때 알림 접근 권한 안내
    let intro = '1';
    try { intro = localStorage.getItem('gagyebu.nativeIntro'); localStorage.setItem('gagyebu.nativeIntro', '1'); } catch {}
    if (!intro && !nativeCall('listenerEnabled', true)) openNotifPerm();
    // 정상 시작을 앱 본체에 알림 (새 버전이 알리지 못하면 이전 버전으로 되돌아감)
    const reverted = nativeCall('otaOk', '', APP_VERSION);
    if (reverted) toast(`새 버전 v${reverted}이 제대로 열리지 않아 이전 버전으로 되돌렸어요`);
    checkOta(true);
  } else if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
})();
