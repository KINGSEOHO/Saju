/**
 * 명경사주 — 리뷰·평가 수집용 Google Apps Script
 *
 * 사용법은 docs/SETUP-SHEETS.md 참고.
 * 1) 구글 스프레드시트 > 확장 프로그램 > Apps Script 에 이 파일 전체를 붙여 넣기
 * 2) 프로젝트 설정 > 스크립트 속성에 ADMIN_TOKEN 추가 (관리자 통계 화면 비밀번호)
 * 3) 배포 > 새 배포 > 웹 앱 (실행: 나, 액세스: 모든 사용자) → 웹 앱 URL 을 사이트 설정에 입력
 *
 * 개인정보: 이름·생년월일·출생 시각은 사이트에서 보내지 않으며, 여기서도 허용된 항목만 저장한다.
 *
 * 이 파일을 고치면 Apps Script에 다시 붙여 넣고 '배포 > 배포 관리 > 수정 > 새 버전'으로 다시 배포해야 반영된다 (주소는 그대로).
 */

var META = [
  ['dayStem', '일간'],
  ['dayPillar', '일주번호'],
  ['gender', '성별'],
  ['ageGroup', '연령대'],
  ['strength', '신강약'],
  ['gyeokguk', '격국'],
  ['yongsin', '용신'],
  ['yongsinMethod', '용신방법'],
  ['confidence', '확실성'],
  ['timeKnown', '시간앎'],
  ['calendar', '달력'],
  ['mbti', 'MBTI'],
  ['jobCat', '직업분야'],
  // 단계별 측정(이벤트)용 — 뒤에 붙여야 예전 행의 열 위치가 그대로다
  ['item', '항목'],
  ['offer', '선택'],
  ['amount', '금액'],
  // 들어온 경로 (2026-12-01부터) — 주소 꼬리표·앱 안 브라우저·넘어온 사이트 도메인. 뒤에 붙인다
  ['src', '유입'],
  ['medium', '매체'],
  ['app', '앱'],
  ['ref', '넘어온곳'],
  // 사이트에서 보낼 때의 시각 (저장에 실패해 나중에 다시 보낸 기록도 언제 일어난 일인지 알 수 있게)
  ['at', '원래시각'],
  // 주소 꼬리표의 utm_campaign · utm_content (어느 글·어느 광고 소재에서 왔는지)
  ['camp', '캠페인'],
  ['content', '소재'],
  // 카드 전부 열기(2026-12) — 어느 카드에서 가림 화면을 보고 눌렀는지. 뒤에 붙인다
  ['card', '카드'],
  // 결제 단계(2026-12) — 고른 결제수단, 결제가 안 된 까닭(결제사 오류 번호 · back = 결제창에서 뒤로 돌아옴). 뒤에 붙인다
  ['method', '결제수단'],
  ['why', '까닭'],
  // 태어난 해(2026-12-20부터) — 양력 연도 4자리만. 광고를 나이 구간별로 나눠 보려고. 뒤에 붙인다
  ['birthYear', '출생연도'],
];

var TABLES = {
  feedback: {
    title: '섹션평가',
    cols: [['created_at', '시각'], ['session_id', '세션'], ['section', '섹션'], ['rating', '정확도'], ['comment', '코멘트']],
  },
  reviews: {
    title: '리뷰',
    cols: [
      ['created_at', '시각'], ['session_id', '세션'], ['overall', '만족도'], ['accuracy', '정확도'], ['detail', '상세함'],
      ['text', '의견'], ['price', '지불의향'], ['features', '원하는기능'], ['compare', '타서비스비교'], ['is_public', '공개동의'],
    ],
  },
  // 의견·제보 (2026-10 추가) — 새 시트로 따로 쌓는다
  opinions: {
    title: '의견',
    cols: [['created_at', '시각'], ['session_id', '세션'], ['topic', '종류'], ['text', '내용']],
  },
  events: {
    title: '이벤트',
    cols: [['created_at', '시각'], ['session_id', '세션'], ['type', '종류']],
  },
};

var SECTIONS = ['summary', 'personality', 'love', 'career', 'wealth', 'health', 'gaeun', 'webtoon'];
// 지금 묻는 가격: 무료 / 1,900원 / 3,900원 / 6,900원 / 9,900원 (예전 응답 값도 계속 받는다)
var PRICES = ['free_only', 'p990', 'p1900', 'p1990', 'p2900', 'p3900', 'p4900', 'p6900', 'p9900', 'p19900', 'p29900'];
var FEATURES = ['monthly', 'compat', 'daeun_detail', 'pdf', 'expert', 'career_deep', 'date_pick', 'name'];
var COMPARES = ['much_better', 'better', 'same', 'worse', 'never'];
var TOPICS = ['wrong', 'bug', 'idea', 'other'];
// 단계별 측정: 접속 → 결과 봄 → 고민 펼침 → (궁합 결과) → 상세·가격 화면 봄 → 결제 버튼 → 결제 완료
var EVENTS = ['analyze', 'share', 'print', 'premium_interest', 'visit', 'concern_open', 'match_result', 'detail_view', 'lock_view', 'pay_click', 'pay_open', 'paid', 'pay_back', 'pay_cancel', 'pay_fail',
  // 무료 화면을 어디까지 봤는지 (2026-12): 질문 답 · 카드 뒤집기 · 카드 풀이 열기 · 웹툰 회차 · 웹툰 마지막 컷
  'hit_answer', 'card_flip', 'card_open', 'toon_ep', 'toon_end',
  // 카카오 로그인 (2026-12): 버튼 누름 · 마침 · 다른 창으로 돌아와 끊김
  'login_start', 'login_done', 'login_fail',
  // 공유 (2026-12): 공유 버튼으로 보냄(어느 버튼 · 어느 길) · 궁합 초대 링크로 엶
  'share_click', 'invite_open'];

function json(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/** 수식 주입 방지 + 길이 제한 */
function safe(v, max) {
  if (v === null || v === undefined) return '';
  var s = String(v).slice(0, max || 200);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}
function int15(v) {
  return typeof v === 'number' && v % 1 === 0 && v >= 1 && v <= 5 ? v : null;
}

function sheetFor(kind) {
  var t = TABLES[kind];
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(t.title);
  var header = t.cols.map(function (c) { return c[1]; }).concat(META.map(function (m) { return m[1]; }));
  if (!sh) {
    sh = ss.insertSheet(t.title);
    sh.appendRow(header);
    sh.setFrozenRows(1);
  } else if (sh.getLastColumn() < header.length) {
    // 스크립트 업데이트로 열이 늘어난 경우 머리글만 보충 (기존 데이터 위치는 그대로)
    sh.getRange(1, 1, 1, header.length).setValues([header]);
  }
  return sh;
}

// 2026-11-30부터 받지 않는 사주 값 — 열은 예전 행 위치 때문에 남겨 두고 비워 둔다 (예전 사이트·밀린 전송에서 와도 버림)
var DROPPED = ['dayStem', 'dayPillar', 'gyeokguk', 'yongsinMethod', 'calendar'];
// 정확도 평가·후기에만 받는 사주 유형 (2026-12 다시 받음) — 이벤트·의견에서 오면 버린다
var RATING_ONLY = ['strength', 'yongsin', 'confidence', 'timeKnown'];

function metaCells(m, kind) {
  m = m && typeof m === 'object' ? m : {};
  var rating = kind === 'feedback' || kind === 'reviews';
  return META.map(function (k) {
    if (DROPPED.indexOf(k[0]) >= 0) return '';
    if (!rating && RATING_ONLY.indexOf(k[0]) >= 0) return '';
    var v = m[k[0]];
    return typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string' ? safe(v, 32) : '';
  });
}

// 보낼 수 있는 양 (2027-01) — 누구나 쓸 수 있는 주소라 마구 보내 시트를 채우지 못하게 한다
// 글자 수: 후기·의견 본문이 2,000자까지라 4,096자면 넉넉하다. 넘으면 저장하지 않는다(다시 보내도 같으니 사이트도 다시 보내지 않는다).
var MAX_BODY = 4096;
// 1분 동안: 한 기기(세션) 40건, 모두 합쳐 300건. 넘으면 'busy'로 답하고, 사이트는 그 기록을 기기에 두었다가 나중에 다시 보낸다.
var PER_SESSION_MIN = 40;
var PER_ALL_MIN = 300;

/** 이번 1분의 횟수를 하나 올리고 올린 뒤의 값을 돌려준다 (스크립트 잠금 안에서 부른다). 캐시가 고장 나면 0 — 막지 않는다 */
function bump(cache, key) {
  try {
    var n = (parseInt(cache.get(key), 10) || 0) + 1;
    cache.put(key, String(n), 120);
    return n;
  } catch (err) {
    return 0;
  }
}

function doPost(e) {
  // 너무 큰 요청은 읽지도 않고 돌려보낸다 ('invalid…'로 답하면 사이트가 다시 보내지 않는다)
  var raw = e && e.postData && typeof e.postData.contents === 'string' ? e.postData.contents : '';
  if (!raw || raw.length > MAX_BODY) return json({ error: 'invalid size' });
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var b = JSON.parse(raw);
    var now = new Date();
    var sid = typeof b.sessionId === 'string' ? safe(b.sessionId, 64) : 'anon';
    // 횟수 제한 — 전체를 먼저, 그다음 이 기기. 세션 번호는 보내는 쪽이 정하는 값이라 전체 한도가 마지막 울타리다
    var cache = CacheService.getScriptCache();
    var minute = Math.floor(now.getTime() / 60000);
    if (bump(cache, 'rl:all:' + minute) > PER_ALL_MIN) return json({ error: 'busy' });
    if (bump(cache, 'rl:s:' + minute + ':' + sid) > PER_SESSION_MIN) return json({ error: 'busy' });
    var row;
    if (b.kind === 'feedback') {
      var rating = int15(b.rating);
      if (SECTIONS.indexOf(b.section) < 0 || rating === null) return json({ error: 'invalid feedback' });
      row = [now, sid, b.section, rating, safe(b.comment, 300)];
    } else if (b.kind === 'reviews') {
      var overall = int15(b.overall);
      var accuracy = int15(b.accuracy);
      if (overall === null || accuracy === null) return json({ error: 'invalid review' });
      var feats = (Array.isArray(b.features) ? b.features : []).filter(function (f) { return FEATURES.indexOf(f) >= 0; });
      row = [
        now, sid, overall, accuracy, int15(b.detail) || '', safe(b.text, 2000),
        PRICES.indexOf(b.price) >= 0 ? b.price : '', feats.join(','),
        COMPARES.indexOf(b.compare) >= 0 ? b.compare : '', b.public === true ? 1 : 0,
      ];
    } else if (b.kind === 'opinions') {
      var text = typeof b.text === 'string' ? b.text.trim() : '';
      if (TOPICS.indexOf(b.topic) < 0 || text.length < 2) return json({ error: 'invalid opinion' });
      row = [now, sid, b.topic, safe(text, 2000)];
    } else if (b.kind === 'events') {
      if (EVENTS.indexOf(b.type) < 0) return json({ error: 'invalid event' });
      row = [now, sid, b.type];
    } else {
      return json({ error: 'unknown kind' });
    }
    sheetFor(b.kind).appendRow(row.concat(metaCells(b.meta, b.kind)));
    return json({ ok: true });
  } catch (err) {
    return json({ error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

/** 관리자 통계용 원본 데이터 (토큰 필요) */
function doGet(e) {
  var token = PropertiesService.getScriptProperties().getProperty('ADMIN_TOKEN');
  if (!token || !e.parameter || e.parameter.token !== token) return json({ error: 'unauthorized' });
  var out = {};
  Object.keys(TABLES).forEach(function (kind) {
    var keys = TABLES[kind].cols.map(function (c) { return c[0]; });
    var metaKeys = META.map(function (m) { return m[0]; });
    var values = sheetFor(kind).getDataRange().getValues().slice(1);
    out[kind] = values.map(function (r) {
      var o = {};
      keys.forEach(function (k, i) { o[k] = r[i] instanceof Date ? r[i].toISOString() : r[i]; });
      var meta = {};
      metaKeys.forEach(function (k, i) {
        var v = r[keys.length + i];
        if (v !== '' && v !== null && v !== undefined) meta[k] = v;
      });
      o.meta = meta;
      return o;
    });
  });
  return json(out);
}
