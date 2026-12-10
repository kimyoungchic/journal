/**
 * 저널·플래너 (Daily Journal & Planner) — Google Apps Script 저장 서버
 * ==========================================================================
 * 저장 구조 (내 드라이브)
 *   저널/
 *     └ {YYYY}/
 *         ├ {YYYY-MM-DD}                 ← 하루 1개의 Google 문서 (그날 첫 기록 때 자동 생성)
 *         └ media/
 *             └ {YYYY-MM-DD}_{HHmmss}.webm   ← 음성 메모 파일
 *
 * · 모든 시간은 Asia/Seoul(한국 시간) 기준입니다.
 * · 앱에서 저장할 때마다 오늘 문서의 "맨 끝"에 HH:mm 시간과 함께 기록이 덧붙습니다.
 * · 그날 문서를 처음 만들 때 다이어리 서식을 입힙니다.
 *     종이 배경(#FFFDF9) · 넉넉한 여백 · 상단 날짜 헤더 · 시간 소제목 · 은은한 구분선
 * · 문서 맨 위 "오늘의 스케줄 & 할일" 섹션은 앱과 제자리에서 같이 갱신됩니다.
 *     스케줄 ← 구글 캘린더(오늘) 에서 읽어 채우고, 그 줄이 곧 백업이 됩니다.
 *              기본 캘린더 + 업무 캘린더를 함께 읽고, 업무 일정은 `[업무] 일정` 처럼 구분해 적습니다.
 *     할일   ← 앱에서 추가·체크하면 `[ ] A 할일` / `[v] A 할일 (09:25 완료)` 로 다시 씁니다.
 *     문서에서 직접 [ ] → [v] 로 고친 경우, 다음 동기화 때 감지 시각을 붙여 반영합니다.
 *   그 아래 "저널 기록" 은 기존처럼 시간순으로 계속 쌓입니다.
 *
 * ★ 처음 한 번만 하면 되는 일
 *   편집기 위쪽 함수 목록에서 authorize 를 고르고 ▶ 실행 → 구글 계정 권한 허용
 *   (그다음 배포 > 새 배포 > 웹 앱 > 액세스: 모든 사용자)
 * ==========================================================================
 */

/* ---------- 저장 위치 ---------- */
/** 최상위 폴더 이름 */
var ROOT_FOLDER_NAME = '저널';
/** 음성 메모를 보관할 하위 폴더 이름 (연도 폴더 아래) */
var MEDIA_FOLDER_NAME = 'media';
/** 시간대 */
var TIMEZONE = 'Asia/Seoul';
/** 앱 안내 페이지에 표시할 GitHub Pages 주소 */
var PAGES_URL = 'https://kimyoungchic.github.io/journal/';

/* ---------- 캘린더 ---------- */
/**
 * 업무 캘린더 — 기본 캘린더와 함께 읽어, 일정표에 `업무` 로 구분해 표시합니다.
 * (가족 등 다른 보조 캘린더는 읽지 않습니다)
 */
var WORK_CALENDAR_ID = '69qjaj6j93ujo6k153u6vm1osk@group.calendar.google.com';
/** 업무 일정을 알아보는 이름표 */
var WORK_TAG = '업무';
/** 문서의 업무 일정 줄 앞에 붙는 글자 — 쓸 때와 읽을 때 같은 글자를 씁니다. */
var WORK_TAG_PREFIX = '[' + WORK_TAG + '] ';

/* ---------- 저장 한도 ---------- */
/** 문서에 넣을 사진의 최대 가로 폭(pt) — PC A4 문서에서도 페이지를 덮지 않도록 */
var MAX_IMAGE_WIDTH = 360;
/** 문서에 넣을 사진의 최대 세로 높이(pt) — 세로로 긴 사진이 페이지를 다 차지하지 않도록 */
var MAX_IMAGE_HEIGHT = 420;
/** 한 번에 저장할 수 있는 사진 장수 */
var MAX_IMAGES_PER_ENTRY = 8;
/** 한 번에 저장할 수 있는 글자 수(안전 장치) */
var MAX_TEXT_LENGTH = 20000;
/** 앱 화면에 돌려줄 최근 기록 개수 */
var RECENT_ENTRY_LIMIT = 5;
/** 문서에 적을 스케줄 최대 개수 */
var MAX_SCHEDULE_ITEMS = 8;
/** 하루에 둘 수 있는 할일 최대 개수 */
var MAX_TODOS = 30;
/** 할일 한 줄 최대 글자 수 */
var MAX_TODO_LENGTH = 120;
/** 할일 우선순위 */
var PRIORITIES = ['A', 'B', 'C'];

/* ---------- 다이어리 서식 ---------- */
/** 종이 배경색 (따뜻한 미색) */
var PAPER_COLOR = '#FFFDF9';
/** 문서 여백(pt) — 위 · 아래 · 왼쪽 · 오른쪽 */
var PAGE_MARGIN_TOP = 54;
var PAGE_MARGIN_BOTTOM = 54;
var PAGE_MARGIN_LEFT = 56;
var PAGE_MARGIN_RIGHT = 56;
/** 헤더 키커 색 ("JOURNAL · 2026") */
var KICKER_COLOR = '#9C6B49';
/** 날짜 제목 색 */
var TITLE_COLOR = '#2B2118';
/** 시간 소제목 글자색 (따뜻한 브라운) */
var TIMESTAMP_COLOR = '#7D4221';
/** 시간 소제목 글자 배경 (연한 베이지) */
var TIMESTAMP_HIGHLIGHT = '#F3E8DE';
/** 본문 글자색 */
var BODY_COLOR = '#2F2923';
/** 음성 메모 링크 색 */
var VOICE_LINK_COLOR = '#7D4221';
/** 음성 메모 링크 문구 (재생시간이 없을 때) */
var VOICE_LINK_LABEL = '🎙️ 음성 메모 (파일 열기)';

/* ---------- 플래너 (스케줄 · 할일) ---------- */
/** 문서 상단 플래너 섹션 제목 — 이 글자로 섹션을 찾습니다. 바꾸면 기존 문서와 이어지지 않습니다. */
var PLANNER_HEADING = '오늘의 스케줄 & 할일';
/** 저널 기록 섹션 제목 — 플래너 섹션의 끝을 알립니다. */
var JOURNAL_HEADING = '저널 기록';
/** 섹션 안의 작은 이름표 */
var PLANNER_SCHEDULE_LABEL = '스케줄';
var PLANNER_TODO_LABEL = '할일';
/** 플래너 섹션 제목 색 */
var PLANNER_TITLE_COLOR = '#7D4221';
/** 섹션 이름표 색 */
var PLANNER_LABEL_COLOR = '#9C6B49';
/** 스케줄·할일 줄 배경 (미색 카드 느낌) */
var PLANNER_SCHEDULE_BG = '#F8EFE1';
var PLANNER_TODO_BG = '#FAF4E9';
/** 끝난 할일 글자색 */
var PLANNER_DONE_COLOR = '#8C7A66';
/** 비어 있는 섹션 안내 글자색 */
var PLANNER_EMPTY_COLOR = '#A89681';


/* ==========================================================================
 * 0. 권한 승인 — 편집기에서 이 함수를 ▶ 실행하면 권한 승인 창이 뜹니다
 * --------------------------------------------------------------------------
 * · 일부러 try/catch 로 감싸지 않았습니다.
 *   권한이 없으면 오류를 감추지 않고 그대로 보여 주어, 원인을 바로 알 수 있게 합니다.
 * · 드라이브와 캘린더를 실제로 한 번씩 건드리므로, 필요한 권한이 모두 함께 요청됩니다.
 * ========================================================================== */
function authorize() {
  var rootName = DriveApp.getRootFolder().getName();
  var calendarName = CalendarApp.getDefaultCalendar().getName();

  // 업무 캘린더도 한 번 건드려, 함께 쓰는 권한이 이 스크립트에 있는지 확인합니다.
  // (없거나 접근할 수 없어도 authorize 자체는 실패하지 않습니다)
  var workName = '(업무 캘린더를 찾지 못했어요)';
  try {
    var workCalendar = CalendarApp.getCalendarById(WORK_CALENDAR_ID);
    if (workCalendar) workName = workCalendar.getName();
  } catch (eWork) {
    workName = '(업무 캘린더 접근 확인 필요)';
  }

  Logger.log('드라이브 최상위 폴더: ' + rootName);
  Logger.log('기본 캘린더: ' + calendarName);
  Logger.log('업무 캘린더: ' + workName);

  return '권한 확인 완료 — 드라이브 "' + rootName + '" · 캘린더 "' + calendarName + '" · 업무 "' + workName + '"';
}


/* ==========================================================================
 * 1. 웹앱 진입점
 * ========================================================================== */

/**
 * GET 진입점
 * · ?action=status  → 오늘 상태 JSON (GitHub Pages 앱의 "연결 확인"에도 씁니다)
 * · 그 밖의 주소    → 이 서버가 무엇인지 알려 주는 간단한 안내 페이지
 *
 * 화면(수첩)은 GitHub Pages 앱이 담당하므로, 여기서는 index.html 을 돌려주지 않습니다.
 */
function doGet(e) {
  var action = requestAction_(e);
  if (isStatusAction_(action)) {
    return jsonOutput_(getTodayStatus());
  }
  return HtmlService.createHtmlOutput(infoPageHtml_())
    .setTitle('저널 · 저장 서버')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * POST 진입점 — GitHub Pages 앱이 보낸 JSON 을 받습니다.
 *
 * 요청 body 예)
 *   { "action": "save", "text": "...", "images": [...], "audio": {...} }
 *   { "action": "status" }
 *
 * 앱은 Content-Type: text/plain;charset=utf-8 로 보냅니다. (CORS 사전 요청 회피)
 * 응답은 항상 JSON 입니다.
 */
function doPost(e) {
  var payload;
  try {
    payload = parsePostPayload_(e);
  } catch (err) {
    return jsonOutput_({ ok: false, error: '요청 내용을 읽지 못했어요: ' + errorMessage_(err) });
  }

  var action = requestAction_(payload);
  if (!action) {
    // action 없이 내용만 온 경우에는 저장으로 봅니다.
    action = (payload.text !== undefined || payload.images !== undefined || payload.audio !== undefined)
      ? 'save'
      : 'help';
  }

  try {
    if (isStatusAction_(action)) return jsonOutput_(getTodayStatus());

    if (action === 'save' || action === 'savejournalentry') {
      return jsonOutput_(saveJournalEntry(payload));
    }
    if (action === 'planner' || action === 'getplanner') {
      return jsonOutput_(getPlannerResponse());
    }
    if (action === 'todoadd' || action === 'addtodo' || action === 'addtodos') {
      return jsonOutput_(addPlannerTodos(payload));
    }
    if (action === 'todotoggle' || action === 'toggletodo' || action === 'settodo') {
      return jsonOutput_(togglePlannerTodo(payload));
    }
    if (action === 'tododelete' || action === 'deletetodo' || action === 'removetodo') {
      return jsonOutput_(deletePlannerTodo(payload));
    }
    if (action === 'day' || action === 'getday' || action === 'dayentries') {
      return jsonOutput_(getDayEntries(payload));
    }
    if (action === 'todaydoc' || action === 'opentodaydoc') {
      return jsonOutput_(getTodayDocUrl());
    }
    if (action === 'help') {
      return jsonOutput_({
        ok: true,
        service: '저널',
        version: 2,
        actions: ['status', 'save', 'planner', 'todoAdd', 'todoToggle', 'todoDelete', 'day', 'todayDoc'],
        message: 'POST 로 {action, text, images, audio} 를 보내 주세요.'
      });
    }
    return jsonOutput_({ ok: false, error: '알 수 없는 요청이에요: ' + action });
  } catch (err2) {
    return jsonOutput_({ ok: false, error: errorMessage_(err2) });
  }
}

/** 상태 조회로 볼 action 인지 (?action=status / ping / getTodayStatus) */
function isStatusAction_(action) {
  return action === 'status' || action === 'gettodaystatus' || action === 'ping';
}

/** 요청에서 action 이름을 꺼냅니다. (?action=, ?fn=, body.action 등) */
function requestAction_(src) {
  src = src || {};
  var value = '';
  try {
    if (src.parameter && src.parameter.action) value = src.parameter.action;
    else if (src.parameter && src.parameter.fn) value = src.parameter.fn;
    else if (src.action) value = src.action;
    else if (src.fn) value = src.fn;
    else if (src.method) value = src.method;
  } catch (err) {
    value = '';
  }
  return String(value || '').replace(/^\s+|\s+$/g, '').toLowerCase();
}

/**
 * POST 로 온 내용을 객체로 만듭니다.
 * · JSON 본문(text/plain) → 그대로 파싱
 * · 폼 본문(payload=... 또는 text=...) → 파라미터에서 복원
 */
function parsePostPayload_(e) {
  if (!e) return {};

  var raw = '';
  try {
    if (e.postData && typeof e.postData.contents === 'string') raw = e.postData.contents;
  } catch (err) {
    raw = '';
  }

  if (!raw && e.parameter) {
    if (typeof e.parameter.payload === 'string') raw = e.parameter.payload;
    else if (e.parameter.text !== undefined) {
      return { action: e.parameter.action || 'save', text: String(e.parameter.text) };
    }
  }

  raw = String(raw || '').replace(/^\uFEFF/, '').replace(/^\s+|\s+$/g, '');
  if (!raw) return {};

  var parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Object.prototype.toString.call(parsed) === '[object Array]') {
    throw new Error('JSON 객체가 아니에요.');
  }
  return parsed;
}

/** 객체를 JSON 응답으로 돌려줍니다. */
function jsonOutput_(value) {
  return ContentService
    .createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}

/** 이 주소가 무엇인지 알려 주는 간단한 안내 페이지 */
function infoPageHtml_() {
  var status = getTodayStatus();
  var saved = (status && status.ok) ? (status.entryCount + '개') : '확인하지 못했어요';
  var today = (status && status.dateStr) ? status.dateStr : '';

  var plannerLine = '플래너는 앱에서 열면 함께 갱신됩니다.';
  if (status && status.ok && status.planner) {
    var pl = status.planner;
    plannerLine = '오늘 할일: ' + (pl.todoCount || 0) + '개 (마친 것 ' + (pl.doneCount || 0) + '개) · 스케줄 '
      + ((pl.schedule || []).length) + '개';
  }

  return [
    '<!DOCTYPE html>',
    '<html lang="ko"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<title>저널 · 저장 서버</title>',
    '<style>',
    'body{margin:0;padding:28px 20px;background:#f6f1e7;color:#2b2118;font-family:-apple-system,"Noto Sans KR","Malgun Gothic",sans-serif;line-height:1.65}',
    '.box{max-width:520px;margin:0 auto;background:#f9f5ec;border:1px solid #e3d9c6;border-radius:14px;padding:22px 20px}',
    'h1{font-size:20px;margin:0 0 10px}',
    'p{margin:0 0 10px;font-size:14px}',
    'a{color:#8b4522}',
    '.small{font-size:12.5px;color:#7c6b58}',
    'b{color:#8b4522}',
    '</style></head><body><div class="box">',
    '<h1>📔 저널 저장 서버</h1>',
    '<p>이 주소는 <b>GitHub Pages 저널 앱</b>이 보낸 기록을 받아 내 구글 드라이브에 저장하는 서버입니다.</p>',
    '<p>수첩은 여기에서 엽니다 → <a href="' + PAGES_URL + '">' + PAGES_URL + '</a></p>',
    '<p>오늘(' + today + ') 남긴 기록: <b>' + saved + '</b></p>',
    '<p>' + plannerLine + '</p>',
    '<p class="small">이 주소를 아는 사람은 누구나 내 드라이브에 기록을 보낼 수 있어요. 다른 사람에게 알려 주지 마세요.</p>',
    '</div></body></html>'
  ].join('');
}


/* ==========================================================================
 * 2. 조회
 * ========================================================================== */

/**
 * 오늘 날짜, 오늘 문서 주소, 오늘 문서의 최근 기록, 플래너(스케줄·할일)를 돌려줍니다.
 * 일기는 읽기만 합니다. (폴더나 문서를 새로 만들지 않습니다)
 * 다만 오늘 문서가 이미 있으면, 플래너 섹션이 없거나 달라졌을 때만 그 섹션을 제자리에서 맞춥니다.
 *
 * @return {Object} { ok, dateStr, weekday, docUrl, entryCount, entries[], planner, capabilities, yesterday, serverTime, error }
 */
function getTodayStatus() {
  try {
    var now = new Date();
    var dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
    var nowHHmm = Utilities.formatDate(now, TIMEZONE, 'HH:mm');

    var info = findDocInfoByDate_(dateStr);
    var doc = info.doc;

    // 기록을 먼저 읽고, 그 다음 플래너 섹션을 맞춥니다. (맞추기는 실패해도 기록은 그대로)
    var entries = doc ? readEntries_(doc) : [];
    var docUrl = doc ? doc.getUrl() : '';
    var planner = doc
      ? syncPlannerForDoc_(doc, dateStr, nowHHmm, true)
      : plannerWithoutDoc_(dateStr, nowHHmm);

    return {
      ok: true,
      dateStr: dateStr,
      weekday: weekdayKo_(dateStr),
      docUrl: docUrl,
      entryCount: entries.totalCount || entries.length,
      entries: entries,
      planner: planner,
      capabilities: { planner: true, schedule: true, day: true, todoTime: true },
      yesterday: yesterdayInfo_(dateStr),
      duplicateDocs: info.duplicates,
      serverTime: nowHHmm
    };
  } catch (err) {
    return {
      ok: false,
      dateStr: '',
      weekday: '',
      docUrl: '',
      entryCount: 0,
      entries: [],
      planner: null,
      capabilities: { planner: false, schedule: false, day: false, todoTime: false },
      yesterday: null,
      duplicateDocs: 0,
      serverTime: '',
      error: errorMessage_(err)
    };
  }
}

/**
 * 오늘 문서를 읽어 최근 기록을 뽑아냅니다. (최신 기록이 배열의 앞)
 * 각 기록: { time: 'HH:mm', text: '내용 요약', photos: 사진 수, hasVoice: true/false }
 */
function readEntries_(doc) {
  var entries = [];
  var current = null;
  var inPlanner = false;

  try {
    var body = doc.getBody();
    var total = body.getNumChildren();

    for (var i = 0; i < total; i++) {
      var child = body.getChild(i);
      var type = child.getType();

      if (type === DocumentApp.ElementType.INLINE_IMAGE) {
        if (current) current.photos += 1;
        continue;
      }
      if (type !== DocumentApp.ElementType.PARAGRAPH) continue;

      var para = child.asParagraph();
      var text = para.getText();

      // 문서 위쪽 "오늘의 스케줄 & 할일" 은 기록이 아니므로 건너뜁니다.
      if (isPlannerHeading_(text)) { inPlanner = true; continue; }
      if (isJournalHeading_(text)) { inPlanner = false; current = null; continue; }
      if (inPlanner) continue;

      var imageCount = countImagesIn_(para);
      var stamp = timestampOf_(para, text);

      if (stamp) {
        current = { time: stamp.time, text: stamp.rest || '', photos: imageCount, hasVoice: false };
        entries.push(current);
        continue;
      }
      if (!current) continue; // 첫 시간 표시 전 내용은 무시

      if (imageCount) current.photos += imageCount;

      var line = String(text).replace(/^\s+|\s+$/g, '');
      if (!line) continue;
      if (line.indexOf('음성 메모') >= 0) {
        current.hasVoice = true;
        continue;
      }
      current.text = current.text ? current.text + '\n' + line : line;
    }
  } catch (err) {
    // 읽기 실패는 치명적이지 않습니다. 지금까지 읽은 것만 돌려줍니다.
  }

  // 미리보기 길이 정리
  for (var j = 0; j < entries.length; j++) {
    var t = entries[j].text || '';
    if (t.length > 160) entries[j].text = t.substring(0, 160) + '…';
  }

  // 최신 RECENT_ENTRY_LIMIT 개만, 최신이 앞으로 (전체 개수는 따로 보관)
  var recent = entries.slice(Math.max(0, entries.length - RECENT_ENTRY_LIMIT)).reverse();
  recent.totalCount = entries.length;
  return recent;
}

/** 단락 안에 들어 있는 사진 수 */
function countImagesIn_(para) {
  var count = 0;
  try {
    for (var k = 0; k < para.getNumChildren(); k++) {
      if (para.getChild(k).getType() === DocumentApp.ElementType.INLINE_IMAGE) count += 1;
    }
  } catch (e) {
    count = 0;
  }
  return count;
}


/* ==========================================================================
 * 3. 저장 (앱의 "저장하기" 버튼)
 * ========================================================================== */

/**
 * 오늘의 기록을 저장합니다.
 *
 * payload = {
 *   text: '메모',
 *   images: [{ name, mimeType, data(base64) }, ...],
 *   audio: { data(base64), mimeType, duration(초) } | null
 * }
 *
 * @return {Object} { ok, dateStr, timeStr, docUrl, savedText, photos, mediaLinks[], entry, warnings[], error }
 */
function saveJournalEntry(payload) {
  var lock = LockService.getUserLock();
  var locked = false;

  try {
    locked = lock.tryLock(30000);
  } catch (e) {
    locked = false;
  }
  if (!locked) {
    return failure_('다른 저장 작업이 진행 중이에요. 잠시 뒤 다시 눌러 주세요.');
  }

  try {
    payload = payload || {};

    // ---------- 1. 입력 정리 ----------
    var text = String(payload.text === undefined || payload.text === null ? '' : payload.text)
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/^\s+|\s+$/g, '');

    if (text.length > MAX_TEXT_LENGTH) text = text.substring(0, MAX_TEXT_LENGTH);

    var images = (payload.images instanceof Array) ? payload.images : [];
    var audio = payload.audio || null;
    var hasAudio = !!(audio && audio.data);

    if (!text && images.length === 0 && !hasAudio) {
      return failure_('내용이 비어 있어요. 메모·사진·음성 중 하나는 남겨 주세요.');
    }

    var warnings = [];

    // ---------- 2. 날짜 / 시간 ----------
    var now = new Date();
    var dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
    var timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm');
    var yearStr = dateStr.substring(0, 4);

    // ---------- 3. 폴더 / 문서 준비 ----------
    var root = getOrCreateRootFolder_();
    var yearFolder = getOrCreateSubFolder_(root, yearStr);

    var info = findDocInfo_(yearFolder, dateStr);
    var doc = info.doc;
    if (info.duplicates > 1) {
      warnings.push('이름이 같은 문서가 ' + info.duplicates + '개 있어 가장 최근 문서에 저장했어요.');
    }
    if (!doc) doc = createDoc_(yearFolder, dateStr);

    // ---------- 4. 문서에 기록 덧붙이기 ----------
    var body = doc.getBody();
    var firstEntryOfDay = !hasEntry_(body);

    if (firstEntryOfDay && !hasHeader_(body)) {
      // 그날 처음 만든 문서 → 다이어리 서식(종이 배경 · 여백 · 날짜 헤더 · 구분선)
      writeHeader_(body, dateStr);
    }

    // 문서 위쪽 플래너 섹션을 지금 상태에 맞춰 둡니다. (실패해도 기록 저장은 계속)
    try {
      syncPlannerForDoc_(doc, dateStr, timeStr, false);
      body = doc.getBody();
    } catch (ePlanner) { /* 플래너 갱신 실패는 기록 저장을 막지 않습니다 */ }

    if (!firstEntryOfDay) body.appendHorizontalRule(); // 기록과 기록 사이 은은한 구분선

    styleTimestamp_(body.appendParagraph(timeStr));
    if (text) styleBodyText_(body.appendParagraph(text));

    // 사진
    var photoCount = 0;
    var photoErrors = 0;
    if (images.length > 0) {
      var toInsert = Math.min(images.length, MAX_IMAGES_PER_ENTRY);
      if (images.length > toInsert) {
        warnings.push('사진은 한 번에 ' + MAX_IMAGES_PER_ENTRY + '장까지 저장돼요. 나머지는 저장하지 못했어요.');
      }
      for (var i = 0; i < toInsert; i++) {
        try {
          if (insertImage_(body, images[i])) photoCount += 1;
        } catch (e) {
          photoErrors += 1;
        }
      }
      if (photoErrors > 0) warnings.push(photoErrors + '장의 사진을 문서에 넣지 못했어요.');
    }

    // 음성 메모
    var mediaLinks = [];
    if (hasAudio) {
      try {
        var saved = saveAudio_(yearFolder, dateStr, timeStr, audio);
        if (saved) {
          var linkPara = body.appendParagraph(voiceLinkLabel_(saved.duration));
          linkPara.setLinkUrl(saved.url);
          styleVoiceLink_(linkPara);
          mediaLinks.push({ type: 'audio', name: saved.name, url: saved.url, duration: saved.duration });
        }
      } catch (e3) {
        warnings.push('음성 메모를 저장하지 못했어요: ' + errorMessage_(e3));
      }
    }

    // ---------- 5. 저장 ----------
    var docUrl = doc.getUrl(); // saveAndClose 전에 주소를 확보합니다.
    doc.saveAndClose();

    // ---------- 6. 앱에 돌려줄 요약 ----------
    var preview = text.length > 160 ? text.substring(0, 160) + '…' : text;

    return {
      ok: true,
      dateStr: dateStr,
      timeStr: timeStr,
      docUrl: docUrl,
      savedText: preview,
      photos: photoCount,
      mediaLinks: mediaLinks,
      entry: { time: timeStr, text: preview, photos: photoCount, hasVoice: mediaLinks.length > 0 },
      warnings: warnings,
      error: ''
    };

  } catch (err) {
    return failure_(errorMessage_(err));
  } finally {
    try {
      lock.releaseLock();
    } catch (e4) { /* 이미 풀렸으면 무시 */ }
  }
}

/** 저장 실패 응답의 기본 형태 */
function failure_(message) {
  return {
    ok: false,
    dateStr: '',
    timeStr: '',
    docUrl: '',
    savedText: '',
    photos: 0,
    mediaLinks: [],
    entry: null,
    warnings: [],
    error: message || '알 수 없는 오류가 발생했어요.'
  };
}


/* ==========================================================================
 * 4. Drive / Docs — 폴더와 문서
 * ========================================================================== */

/** 저널 최상위 폴더를 찾고, 없으면 만듭니다. */
function getOrCreateRootFolder_() {
  var folder = findSubFolder_(null, ROOT_FOLDER_NAME);
  if (folder) return folder;

  try {
    return DriveApp.createFolder(ROOT_FOLDER_NAME);
  } catch (e) {
    throw new Error('"' + ROOT_FOLDER_NAME + '" 폴더를 만들지 못했어요. Drive 권한을 확인해 주세요.');
  }
}

/** 폴더를 찾고, 없으면 만듭니다. (연도 폴더, media 폴더에서 사용) */
function getOrCreateSubFolder_(parent, name) {
  var folder = findSubFolder_(parent, name);
  if (folder) return folder;

  try {
    return parent.createFolder(name);
  } catch (e) {
    throw new Error('"' + name + '" 폴더를 만들지 못했어요. Drive 권한을 확인해 주세요.');
  }
}

/**
 * 폴더를 이름으로 찾습니다. (휴지통에 있는 항목은 건너뜁니다)
 * parent 가 null 이면 내 드라이브에서 찾습니다.
 */
function findSubFolder_(parent, name) {
  try {
    var it = parent ? parent.getFoldersByName(name) : DriveApp.getFoldersByName(name);
    while (it.hasNext()) {
      var folder = it.next();
      if (folder.isTrashed()) continue;
      return folder;
    }
  } catch (e) {
    // 권한/일시 오류는 "없음"으로 취급합니다.
  }
  return null;
}

/**
 * 폴더 안에서 이름이 name 인 Google 문서를 찾습니다.
 * 같은 이름이 여러 개면 가장 최근에 수정된 문서를 씁니다.
 *
 * @return {{doc: Document|null, duplicates: number}}
 */
function findDocInfo_(folder, name) {
  var best = null;
  var bestTime = 0;
  var duplicates = 0;

  try {
    var it = folder.getFilesByName(name);
    while (it.hasNext()) {
      var file = it.next();
      if (file.isTrashed()) continue;
      if (file.getMimeType() !== MimeType.GOOGLE_DOCS) continue;

      duplicates += 1;
      var updated = 0;
      try {
        updated = file.getLastUpdated().getTime();
      } catch (e) {
        updated = 0;
      }
      if (!best || updated > bestTime) {
        best = file.getId();
        bestTime = updated;
      }
    }
  } catch (e) {
    // 검색 실패 → 없는 것으로 처리하고 새로 만듭니다.
  }

  var doc = null;
  if (best) {
    try {
      doc = DocumentApp.openById(best);
    } catch (e2) {
      doc = null;
    }
  }
  return { doc: doc, duplicates: duplicates };
}

/**
 * 오늘의 문서를 새로 만들어 연도 폴더로 옮깁니다.
 * (DocumentApp.create 는 내 드라이브 최상위에 만들기 때문에 moveTo 가 필요합니다)
 */
function createDoc_(folder, name) {
  var doc = DocumentApp.create(name);
  try {
    DriveApp.getFileById(doc.getId()).moveTo(folder);
  } catch (e) {
    // 이동에 실패해도 문서는 쓸 수 있으므로 계속 진행합니다.
  }
  return doc;
}

/**
 * 날짜로 그날 문서를 찾습니다. (없으면 doc=null, 만들지 않음)
 * 같은 이름의 문서가 몇 개인지(duplicates)도 함께 알려 줍니다.
 *
 * @return {{doc: Document|null, duplicates: number}}
 */
function findDocInfoByDate_(dateStr) {
  var none = { doc: null, duplicates: 0 };
  try {
    var root = findSubFolder_(null, ROOT_FOLDER_NAME);
    if (!root) return none;
    var yearFolder = findSubFolder_(root, String(dateStr).substring(0, 4));
    if (!yearFolder) return none;
    return findDocInfo_(yearFolder, dateStr);
  } catch (e) {
    return none;
  }
}

/** 날짜로 그날 문서를 찾습니다. (없으면 null) */
function findDocByDate_(dateStr) {
  return findDocInfoByDate_(dateStr).doc;
}

/** 오늘 문서를 찾고, 없으면 다이어리 서식으로 만들어 돌려줍니다. (할일을 처음 적을 때) */
function ensureTodayDoc_(dateStr) {
  var doc = findDocByDate_(dateStr);
  if (doc) return doc;

  var root = getOrCreateRootFolder_();
  var yearFolder = getOrCreateSubFolder_(root, String(dateStr).substring(0, 4));

  var info = findDocInfo_(yearFolder, dateStr);
  if (info.doc) return info.doc;

  var created = createDoc_(yearFolder, dateStr);
  try {
    var body = created.getBody();
    if (!hasHeader_(body)) writeHeader_(body, dateStr);
  } catch (e) { /* 서식 실패는 무시 — 플래너 섹션은 그래도 들어갑니다 */ }
  return created;
}

/** 본문에서 첫 번째 빈 단락을 찾습니다. (새 문서의 기본 빈 줄 재사용) */
function firstEmptyParagraph_(body) {
  try {
    var paras = body.getParagraphs();
    for (var i = 0; i < paras.length; i++) {
      if (paras[i].getText().replace(/\s/g, '') === '') return paras[i];
    }
  } catch (e) { /* 무시 */ }
  return null;
}

/** 본문에 이미 시간 기록이 있는지 */
function hasEntry_(body) {
  try {
    var total = body.getNumChildren();
    for (var i = 0; i < total; i++) {
      var c = body.getChild(i);
      if (c.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
      var p = c.asParagraph();
      if (timestampOf_(p, p.getText())) return true;
    }
  } catch (e) { /* 무시 */ }
  return false;
}

/** 본문에서 조건에 맞는 첫 단락의 위치 (없으면 -1) */
function findParagraphIndex_(body, tester) {
  try {
    var total = body.getNumChildren();
    for (var i = 0; i < total; i++) {
      var c = body.getChild(i);
      if (c.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
      if (tester(String(c.asParagraph().getText() || ''))) return i;
    }
  } catch (e) { /* 무시 */ }
  return -1;
}


/* ==========================================================================
 * 5. 다이어리 서식
 * --------------------------------------------------------------------------
 * · 종이 배경(#FFFDF9) + 넉넉한 여백
 * · 맨 위: JOURNAL · {연도} 키커 → YYYY년 M월 D일 {요일} 제목 → 가로 구분선
 * · 기록: HH:mm 시간 소제목(브라운 + 연한 베이지 하이라이트) → 본문(줄간격 1.5)
 *        → 사진 → 음성 메모 링크(브라운)
 * · 모든 꾸미기는 실패해도 저장을 막지 않습니다. (try/catch)
 * ========================================================================== */

/** 새 문서의 첫 단락이 이미 날짜 헤더인지 확인합니다. */
function hasHeader_(body) {
  try {
    var paras = body.getParagraphs();
    if (!paras.length) return false;
    return String(paras[0].getText()).indexOf('JOURNAL · ') === 0;
  } catch (e) {
    return false;
  }
}

/** 종이 느낌이 나도록 문서 전체 배경색과 여백을 정리합니다. */
function applyPaperStyle_(body) {
  var attrs = {};
  attrs[DocumentApp.Attribute.BACKGROUND_COLOR] = PAPER_COLOR;
  try {
    body.setAttributes(attrs);
  } catch (e) { /* 배경색은 선택 사항 */ }
  try { body.setMarginTop(PAGE_MARGIN_TOP); } catch (e) { /* 무시 */ }
  try { body.setMarginBottom(PAGE_MARGIN_BOTTOM); } catch (e) { /* 무시 */ }
  try { body.setMarginLeft(PAGE_MARGIN_LEFT); } catch (e) { /* 무시 */ }
  try { body.setMarginRight(PAGE_MARGIN_RIGHT); } catch (e) { /* 무시 */ }
}

/**
 * 문서 맨 위에 다이어리 헤더를 넣습니다. (그날 문서를 처음 만들 때 한 번만)
 * 새 문서의 기본 빈 단락을 키커 줄로 재사용해 위쪽 빈 줄이 생기지 않게 합니다.
 */
function writeHeader_(body, dateStr) {
  applyPaperStyle_(body);

  var kicker = firstEmptyParagraph_(body);
  if (!kicker) kicker = body.appendParagraph('');
  kicker.setText('JOURNAL · ' + String(dateStr).substring(0, 4));
  styleKicker_(kicker);

  styleTitle_(body.appendParagraph(titleForDate_(dateStr)));

  body.appendHorizontalRule();
}

/** '2026-11-26' → '2026년 11월 26일 목요일' */
function titleForDate_(dateStr) {
  var s = String(dateStr || '');
  var year = s.substring(0, 4);
  var month = Number(s.substring(5, 7));
  var day = Number(s.substring(8, 10));
  if (!year || !month || !day) return s;
  var weekday = weekdayKo_(s);
  return year + '년 ' + month + '월 ' + day + '일' + (weekday ? ' ' + weekday + '요일' : '');
}

/** 헤더 키커 — 작은 갈색 대문자 느낌의 줄 */
function styleKicker_(para) {
  try {
    para.setSpacingBefore(0);
    para.setSpacingAfter(2);
    para.editAsText().setBold(true).setFontSize(9).setForegroundColor(KICKER_COLOR);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 날짜 제목 — 진한 갈색 큰 글씨 */
function styleTitle_(para) {
  try {
    para.setSpacingBefore(0);
    para.setSpacingAfter(6);
    para.editAsText().setBold(true).setFontSize(20).setForegroundColor(TITLE_COLOR);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** HH:mm 시간 소제목 — 브라운 글씨 + 연한 베이지 하이라이트 */
function styleTimestamp_(para) {
  try {
    para.setSpacingBefore(10);
    para.setSpacingAfter(4);
    para.setLineSpacing(1.2);
    para.editAsText()
      .setBold(true)
      .setFontSize(12)
      .setForegroundColor(TIMESTAMP_COLOR)
      .setBackgroundColor(TIMESTAMP_HIGHLIGHT);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 본문 — 차분한 먹색, 11pt, 줄간격 1.5 */
function styleBodyText_(para) {
  try {
    para.setSpacingBefore(0);
    para.setSpacingAfter(10);
    para.setLineSpacing(1.5);
    para.editAsText().setFontSize(11).setForegroundColor(BODY_COLOR);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 음성 메모 링크 — 브라운 강조, 조금 작고 기울인 글씨 */
function styleVoiceLink_(para) {
  try {
    para.setSpacingBefore(2);
    para.setSpacingAfter(10);
    para.setLineSpacing(1.3);
    para.editAsText().setFontSize(10).setItalic(true).setForegroundColor(VOICE_LINK_COLOR);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 사진 단락의 앞뒤 여백을 정리합니다. */
function stylePhotoParagraph_(picture) {
  try {
    var parent = picture ? picture.getParent() : null;
    if (!parent) return;
    if (parent.getType() !== DocumentApp.ElementType.PARAGRAPH) return;
    var para = parent.asParagraph();
    para.setSpacingBefore(4);
    para.setSpacingAfter(12);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 음성 메모 링크 문구 (재생시간이 있으면 '0:42' 형태로) */
function voiceLinkLabel_(duration) {
  var mmss = formatDuration_(duration);
  if (!mmss) return VOICE_LINK_LABEL;
  return '🎙️ 음성 메모 · ' + mmss + ' (파일 열기)';
}

/** 초 → 'm:ss' (0 이하면 빈 문자열) */
function formatDuration_(seconds) {
  var total = Math.round(Number(seconds));
  if (!isFinite(total) || total <= 0) return '';
  var minutes = Math.floor(total / 60);
  var rest = total % 60;
  return minutes + ':' + (rest < 10 ? '0' + rest : String(rest));
}

/**
 * 단락이 시간 소제목인지 판별합니다.
 * · 새 서식: '15:40' 한 줄 (브라운 글씨)
 * · 예전 서식: '[15:40]' (같은 단락에 본문이 이어질 수도 있음)
 *
 * @return {{time: string, rest: string}|null}
 */
function timestampOf_(para, text) {
  var line = String(text === undefined || text === null ? '' : text);

  var plain = line.match(/^\s*(\d{1,2}:\d{2})\s*$/);
  if (plain && isTimestampColor_(para)) return { time: plain[1], rest: '' };

  var legacy = line.match(/^\s*\[(\d{1,2}:\d{2})\]\s*([\s\S]*)$/);
  if (legacy) {
    return { time: legacy[1], rest: String(legacy[2] || '').replace(/^\s+|\s+$/g, '') };
  }
  return null;
}

/** 시간 소제목 글자색인지 확인합니다. (본문에 우연히 '14:20'만 있는 줄과 구분) */
function isTimestampColor_(para) {
  var color = '';
  try {
    color = String(para.editAsText().getForegroundColor() || '').toLowerCase();
  } catch (e) {
    color = '';
  }
  if (!color) return true; // 색을 읽지 못하면 모양만으로 판단
  return color === String(TIMESTAMP_COLOR).toLowerCase();
}


/* ==========================================================================
 * 6. 사진 / 음성 메모
 * ========================================================================== */

/**
 * base64 사진을 문서에 넣고, 보기 좋은 크기로 줄입니다.
 * @return {InlineImage|null}
 */
function insertImage_(body, image) {
  image = image || {};
  var raw = stripDataUrl_(image.data);
  if (!raw) return null;

  var mime = String(image.mimeType || 'image/jpeg');
  if (mime.indexOf('image/') !== 0) mime = 'image/jpeg';
  var name = image.name ? String(image.name) : 'photo.jpg';

  var blob = Utilities.newBlob(Utilities.base64Decode(raw), mime, name);
  var picture = body.appendImage(blob);
  fitImageSize_(picture);
  stylePhotoParagraph_(picture);
  return picture;
}

/**
 * 사진이 최대 폭/높이를 넘으면 가로·세로 비율을 그대로 두고 줄입니다.
 * (상한 안에 들어오는 작은 사진과 손글씨 그림은 그대로 둡니다)
 */
function fitImageSize_(picture) {
  try {
    var width = picture.getWidth();
    var height = picture.getHeight();
    if (!width || !height) return;

    var scale = 1;
    if (width > MAX_IMAGE_WIDTH) scale = Math.min(scale, MAX_IMAGE_WIDTH / width);
    if (height > MAX_IMAGE_HEIGHT) scale = Math.min(scale, MAX_IMAGE_HEIGHT / height);
    if (scale >= 1) return; // 이미 상한 안

    picture.setWidth(Math.max(1, Math.round(width * scale)));
    picture.setHeight(Math.max(1, Math.round(height * scale)));
  } catch (e) { /* 크기 조정 실패는 무시 */ }
}

/**
 * 음성 메모를 저널/{YYYY}/media/ 에 저장하고 링크 정보를 돌려줍니다.
 * @return {{name: string, url: string, duration: number}|null}
 */
function saveAudio_(yearFolder, dateStr, timeStr, audio) {
  var raw = stripDataUrl_(audio.data);
  if (!raw) return null;

  var mime = String(audio.mimeType || 'audio/webm');
  var ext = extensionForAudio_(mime);
  var stamp = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd_HHmmss');
  var fileName = uniqueFileName_(yearFolder, stamp, ext);

  var mediaFolder = getOrCreateSubFolder_(yearFolder, MEDIA_FOLDER_NAME);
  var blob = Utilities.newBlob(Utilities.base64Decode(raw), mime, fileName);
  var file = mediaFolder.createFile(blob);

  try {
    file.setDescription('저널 음성 메모 · ' + dateStr + ' ' + timeStr);
  } catch (e) { /* 설명은 선택 사항 */ }

  return { name: fileName, url: file.getUrl(), duration: Number(audio.duration || 0) };
}

/** media 폴더 안에서 파일명이 겹치지 않게 만듭니다. */
function uniqueFileName_(yearFolder, stamp, ext) {
  var base = stamp;
  var name = base + '.' + ext;
  try {
    var mediaFolder = findSubFolder_(yearFolder, MEDIA_FOLDER_NAME);
    if (!mediaFolder) return name;

    var index = 2;
    while (mediaFolder.getFilesByName(name).hasNext()) {
      name = base + '-' + index + '.' + ext;
      index += 1;
      if (index > 50) break;
    }
  } catch (e) { /* 무시 */ }
  return name;
}

/** audio MIME 타입에 맞는 확장자 */
function extensionForAudio_(mime) {
  var m = String(mime || '').toLowerCase();
  if (m.indexOf('webm') >= 0) return 'webm';
  if (m.indexOf('ogg') >= 0) return 'ogg';
  if (m.indexOf('mp4') >= 0 || m.indexOf('m4a') >= 0) return 'm4a';
  if (m.indexOf('aac') >= 0) return 'aac';
  if (m.indexOf('mpeg') >= 0 || m.indexOf('mp3') >= 0) return 'mp3';
  if (m.indexOf('wav') >= 0) return 'wav';
  if (m.indexOf('3gpp') >= 0) return '3gp';
  if (m.indexOf('amr') >= 0) return 'amr';
  return 'webm';
}


/* ==========================================================================
 * 7. 플래너 (스케줄 & 할일)
 * --------------------------------------------------------------------------
 * · 스케줄: 구글 캘린더(오늘) 에서 읽어, 시각이 있는 일정만 추려 문서에 적습니다.
 *           캘린더를 읽지 못하면 문서에 이미 적혀 있던 스케줄 줄을 그대로 씁니다(백업).
 * · 할일:   문서의 플래너 섹션에 `[ ] A 할일` / `[v] A 할일 (09:25 완료)` 로 적습니다.
 *           앱에서 체크하면 서버 시각으로 완료 시각을 적고, 문서에서 직접 [v] 로 고치면
 *           다음 동기화 때 감지 시각을 붙입니다.
 * · 섹션은 옮기지 않고 제자리에서 다시 씁니다. (그 아래 저널 기록은 건드리지 않음)
 * ========================================================================== */

/** 앱의 플래너 새로고침 요청 */
function getPlannerResponse() {
  try {
    var now = new Date();
    var dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
    var nowHHmm = Utilities.formatDate(now, TIMEZONE, 'HH:mm');

    var doc = findDocByDate_(dateStr);
    var planner = doc
      ? syncPlannerForDoc_(doc, dateStr, nowHHmm, true)
      : plannerWithoutDoc_(dateStr, nowHHmm);

    return { ok: true, planner: planner, docUrl: planner.docUrl || '', error: '' };
  } catch (err) {
    return { ok: false, planner: null, docUrl: '', error: errorMessage_(err) };
  }
}

/** 오늘 문서의 플래너 섹션을 읽어 앱에 돌려줄 모양으로 만듭니다. (달라졌으면 제자리에서 다시 씀) */
function syncPlannerForDoc_(doc, dateStr, nowHHmm, closeIt) {
  var planner = mergePlanner_(dateStr, readPlannerBlock_(doc), readCalendarEvents_(dateStr), nowHHmm);

  var wrote = false;
  if (planner.changed) {
    try {
      writePlannerBlock_(doc, dateStr, planner);
      wrote = true;
    } catch (e) { /* 갱신 실패는 앱 표시를 막지 않음 */ }
  }

  var out = publicPlanner_(planner, nowHHmm);
  out.docUrl = doc ? doc.getUrl() : '';
  out.docExists = true;
  out.updated = wrote;

  if (closeIt && doc) {
    try { doc.saveAndClose(); } catch (eClose) { /* 무시 */ }
  }
  return out;
}

/** 오늘 문서가 아직 없을 때 — 캘린더 일정만 보여줍니다. (폴더·문서를 만들지 않음) */
function plannerWithoutDoc_(dateStr, nowHHmm) {
  var cal = readCalendarEvents_(dateStr);
  var planner = {
    dateStr: dateStr,
    todos: [],
    schedule: cal.ok ? cal.events.slice(0, MAX_SCHEDULE_ITEMS) : [],
    scheduleSource: cal.ok ? 'calendar' : 'empty',
    calendarOk: !!cal.ok,
    calendarError: cal.error || '',
    changed: false,
    hasBlock: false,
    nowHHmm: nowHHmm
  };
  var out = publicPlanner_(planner, nowHHmm);
  out.docUrl = '';
  out.docExists = false;
  out.updated = false;
  return out;
}

/** 섹션에서 읽은 줄 + 캘린더 + 지금 시각을 합쳐 플래너 상태를 만듭니다. */
function mergePlanner_(dateStr, block, cal, nowHHmm) {
  var planner = {
    dateStr: dateStr,
    todos: [],
    schedule: [],
    scheduleSource: 'calendar',
    // 기본 캘린더를 읽지 못했으면(partial) 문서의 백업 줄을 그대로 씁니다.
    calendarOk: !!(cal && cal.ok && !cal.partial),
    calendarError: (cal && cal.error) || '',
    changed: false,
    hasBlock: !!(block && block.found),
    nowHHmm: nowHHmm
  };

  if (block && block.todos) {
    for (var i = 0; i < block.todos.length; i++) {
      var t = block.todos[i];
      var item = {
        priority: normalizePriority_(t.priority),
        text: t.text,
        done: !!t.done,
        doneAt: cleanTime_(t.doneAt)
      };
      // 문서에서 직접 [v] 로 고쳤는데 시각이 비어 있으면, 감지한 지금 시각을 붙입니다.
      if (item.done && !item.doneAt) {
        item.doneAt = nowHHmm;
        planner.changed = true;
      }
      planner.todos.push(item);
    }
  }

  if (planner.calendarOk) {
    planner.schedule = (cal.events || []).slice(0, MAX_SCHEDULE_ITEMS);
    if (!block || !block.found || !sameSchedule_(block.schedule, planner.schedule)) planner.changed = true;
  } else {
    planner.schedule = (block && block.schedule) ? block.schedule.slice(0, MAX_SCHEDULE_ITEMS) : [];
    planner.scheduleSource = planner.schedule.length ? 'backup' : 'empty';
  }

  if (!planner.hasBlock) planner.changed = true;
  return planner;
}

/** 앱·문서에 돌려줄 플래너 모양 */
function publicPlanner_(planner, nowHHmm) {
  var todos = planner.todos || [];
  var doneCount = 0;
  for (var i = 0; i < todos.length; i++) {
    if (todos[i].done) doneCount += 1;
  }
  return {
    ok: true,
    dateStr: planner.dateStr,
    updatedAt: nowHHmm || planner.nowHHmm || '',
    serverTime: nowHHmm || planner.nowHHmm || '',
    schedule: planner.schedule || [],
    scheduleSource: planner.scheduleSource || 'empty',
    calendarOk: !!planner.calendarOk,
    calendarError: planner.calendarError || '',
    todos: todos,
    todoCount: todos.length,
    doneCount: doneCount,
    docUrl: '',
    docExists: false,
    updated: false,
    error: ''
  };
}

/**
 * 오늘 캘린더 일정 중 '시간이 있는 일정'만 뽑습니다.
 *
 * 두 캘린더를 함께 읽어 시간순으로 합칩니다.
 *   · 기본 캘린더 (CalendarApp.getDefaultCalendar())   → isWork: false
 *   · 업무 캘린더 (WORK_CALENDAR_ID)                    → isWork: true
 * 그 밖의 보조 캘린더(가족 등)는 읽지 않습니다.
 *
 * 읽지 못하는 경우를 구분해 돌려줍니다.
 *   · 캘린더 서비스가 없는 경우 / 날짜를 읽지 못한 경우  → calendarFailure_
 *   · 업무 캘린더가 없거나 접근할 수 없는 경우           → 기본 캘린더만으로 정상 동작
 *   · 기본 캘린더만 읽지 못한 경우                      → ok:true · partial:true
 *     (업무 일정은 돌려주되, 문서에 적혀 있던 기본 캘린더 일정 백업을 지우지 않도록
 *      플래너는 캘린더 대신 문서의 백업 줄을 씁니다)
 *   · 둘 다 읽지 못한 경우                              → calendarFailure_
 * 이때 error 에는 앱 화면에 그대로 보여 줄 수 있는 사유가 담깁니다.
 *
 * @return {{ok: boolean, events: Array, total: number, error: string, partial: boolean}}
 */
function readCalendarEvents_(dateStr) {
  if (typeof CalendarApp === 'undefined') {
    return calendarFailure_('이 스크립트에서 캘린더 서비스를 쓸 수 없어요.');
  }

  var dayStart = new Date(String(dateStr) + 'T00:00:00+09:00');
  if (isNaN(dayStart.getTime())) {
    return calendarFailure_('날짜(' + dateStr + ')를 읽지 못했어요.');
  }
  var dayEnd = new Date(dayStart.getTime() + 24 * 3600 * 1000);

  var events = [];
  var readOk = false;
  var primaryOk = false;
  var errorText = '';

  // 1) 기본 캘린더 — 권한이 없으면 여기서 오류가 나거나 null 이 옵니다.
  var primary = null;
  try {
    primary = CalendarApp.getDefaultCalendar();
  } catch (eCal) {
    errorText = calendarErrorText_(eCal);
  }
  if (!primary) {
    if (!errorText) errorText = '기본 캘린더를 찾지 못했어요. 구글 캘린더에 로그인되어 있는지 확인해 주세요.';
  } else {
    try {
      collectCalendarEvents_(events, primary.getEvents(dayStart, dayEnd) || [], false);
      readOk = true;
      primaryOk = true;
    } catch (eList) {
      errorText = calendarErrorText_(eList);
    }
  }

  // 2) 업무 캘린더 — 없거나(null) 접근할 수 없어도 기본 캘린더 결과만으로 계속합니다.
  var work = null;
  try {
    if (typeof CalendarApp.getCalendarById === 'function') {
      work = CalendarApp.getCalendarById(WORK_CALENDAR_ID);
    }
  } catch (eWork) {
    work = null;
  }
  if (work) {
    try {
      collectCalendarEvents_(events, work.getEvents(dayStart, dayEnd) || [], true);
      readOk = true;
    } catch (eWorkList) {
      if (!readOk) errorText = calendarErrorText_(eWorkList);
    }
  }

  // 둘 다 읽지 못했을 때만 실패로 돌려줍니다.
  if (!readOk) return calendarFailure_(errorText || '캘린더를 읽지 못했어요.');

  events.sort(compareSchedule_);

  return {
    ok: true,
    events: events.slice(0, MAX_SCHEDULE_ITEMS),
    total: events.length,
    error: primaryOk ? '' : errorText,
    partial: !primaryOk
  };
}

/**
 * 캘린더에서 받은 일정 목록을 플래너 모양으로 옮겨 담습니다.
 * 업무 캘린더에서 읽은 일정은 isWork: true 로 표시합니다.
 * (제목에 이미 [업무] 를 적어 둔 일정도 업무 일정으로 보고, 이름표는 한 번만 붙입니다)
 */
function collectCalendarEvents_(out, list, isWork) {
  for (var i = 0; i < list.length; i++) {
    var ev = list[i];
    var declined = false;
    try {
      if (typeof CalendarApp.GuestStatus !== 'undefined' && typeof ev.getMyStatus === 'function') {
        declined = (ev.getMyStatus() === CalendarApp.GuestStatus.NO);
      }
    } catch (eStatus) { declined = false; }
    if (declined) continue;

    var item = { time: '종일', title: '', location: '', isWork: !!isWork, calendar: isWork ? 'work' : 'primary' };
    try { item.title = String(ev.getTitle() || '').trim(); } catch (e1) { item.title = ''; }

    var tagged = splitWorkTag_(item.title);
    if (tagged.isWork) {
      item.isWork = true;
      item.calendar = 'work';
      item.title = tagged.title;
    }
    if (!item.title) item.title = '(제목 없음)';

    var allDay = false;
    try { allDay = !!ev.isAllDayEvent(); } catch (e2) { allDay = false; }
    if (!allDay) {
      try { item.time = Utilities.formatDate(ev.getStartTime(), TIMEZONE, 'HH:mm'); } catch (e3) { item.time = '종일'; }
    }
    try { item.location = String(ev.getLocation() || '').trim(); } catch (e4) { item.location = ''; }
    out.push(item);
  }
}

/** 캘린더를 읽지 못했을 때의 응답 */
function calendarFailure_(message) {
  return { ok: false, events: [], total: 0, error: message || '캘린더를 읽지 못했어요.', partial: false };
}

/**
 * 캘린더 오류를 사람이 읽을 문장으로 바꿉니다.
 * 권한 문제는 원인과 할 일을 함께 알려 줍니다. (앱 화면에 그대로 나옵니다)
 */
function calendarErrorText_(err) {
  var raw = errorMessage_(err);
  if (/authoriz|permission|scope|not been granted|denied|권한/i.test(raw)) {
    return '캘린더 접근 권한이 없어요. Apps Script 편집기에서 authorize 를 한 번 실행해 권한을 허용해 주세요. (원문: '
      + raw + ')';
  }
  return raw;
}

/** 일정 정렬 — 종일 먼저, 그다음 시각 순, 같으면 제목 순 */
function compareSchedule_(a, b) {
  var ra = (a.time === '종일') ? '00:00' : a.time;
  var rb = (b.time === '종일') ? '00:00' : b.time;
  if (ra < rb) return -1;
  if (ra > rb) return 1;
  if (a.title < b.title) return -1;
  if (a.title > b.title) return 1;
  return 0;
}

/**
 * 플래너 섹션의 위치를 찾습니다.
 * start = 제목 줄, end = 섹션 끝(저널 기록 제목 또는 첫 시간 기록) 바로 앞.
 *
 * @return {{found: boolean, start: number, end: number, hasJournalHeading: boolean}}
 */
function plannerRange_(body) {
  var total = body.getNumChildren();
  var start = findParagraphIndex_(body, isPlannerHeading_);
  if (start < 0) return { found: false, start: -1, end: -1, hasJournalHeading: false };

  var end = total;
  var hasJournalHeading = false;
  for (var i = start + 1; i < total; i++) {
    var child = body.getChild(i);
    if (child.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;
    var para = child.asParagraph();
    var text = String(para.getText() || '');
    if (isJournalHeading_(text)) { end = i; hasJournalHeading = true; break; }
    if (timestampOf_(para, text)) { end = i; break; }
  }
  return { found: true, start: start, end: end, hasJournalHeading: hasJournalHeading };
}

/** 문서의 플래너 섹션을 읽습니다. (없으면 found=false) */
function readPlannerBlock_(doc) {
  var out = { found: false, schedule: [], todos: [], startIndex: -1, endIndex: -1 };
  if (!doc) return out;

  try {
    var body = doc.getBody();
    var range = plannerRange_(body);
    if (!range.found) return out;

    out.found = true;
    out.startIndex = range.start;
    out.endIndex = range.end;

    for (var k = range.start + 1; k < range.end; k++) {
      var el = body.getChild(k);
      if (el.getType() !== DocumentApp.ElementType.PARAGRAPH) continue;

      var plain = normalizeText_(el.asParagraph().getText());
      if (!plain) continue;
      if (plain === PLANNER_SCHEDULE_LABEL) { out.hasScheduleLabel = true; continue; }
      if (plain === PLANNER_TODO_LABEL) { out.hasTodoLabel = true; continue; }

      var todo = parseTodoLine_(plain);
      if (todo) { out.todos.push(todo); continue; }

      var ev = parseScheduleLine_(plain);
      if (ev) { out.schedule.push(ev); continue; }
    }
  } catch (err) {
    // 읽기 실패는 치명적이지 않습니다.
  }
  return out;
}

/** 플래너 섹션을 그 자리에서 다시 씁니다. (아래 저널 기록은 그대로) */
function writePlannerBlock_(doc, dateStr, planner) {
  var body = doc.getBody();
  var range = plannerRange_(body);
  var at;

  if (!range.found) {
    at = insertionIndexForPlanner_(body);
  } else {
    at = range.start;

    // 다시 쓸 범위: 제목 줄 ~ '저널 기록' (있으면 그 제목과 뒤따르는 구분선까지)
    var total = body.getNumChildren();
    var removeTo = range.hasJournalHeading ? range.end + 1 : range.end;
    if (range.hasJournalHeading && removeTo < total
        && body.getChild(removeTo).getType() === DocumentApp.ElementType.HORIZONTAL_RULE) {
      removeTo += 1;
    }
    for (var j = removeTo - 1; j >= range.start; j--) {
      try { body.removeChild(body.getChild(j)); } catch (eRm) { /* 무시 */ }
    }
  }

  var items = buildPlannerElements_(planner);
  for (var k = 0; k < items.length; k++) {
    var item = items[k];
    if (item.kind === 'rule') {
      try { body.insertHorizontalRule(at); at += 1; } catch (eRule) { /* 무시 */ }
      continue;
    }
    var para;
    try {
      para = body.insertParagraph(at, item.text);
    } catch (eIns) {
      break; // 더 넣지 못하면 여기서 멈춥니다 (문서를 망가뜨리지 않음)
    }
    at += 1;
    stylePlannerElement_(para, item);
  }
}

/** 문서에 쓸 플래너 줄 목록 (제목 → 스케줄 → 할일 → 구분선 → '저널 기록') */
function buildPlannerElements_(planner) {
  var items = [{ kind: 'title', text: PLANNER_HEADING }];

  items.push({ kind: 'label', text: PLANNER_SCHEDULE_LABEL });
  var events = planner.schedule || [];
  if (events.length) {
    for (var i = 0; i < events.length; i++) {
      items.push({ kind: 'schedule', text: scheduleLine_(events[i]) });
    }
  } else {
    items.push({ kind: 'empty', text: '오늘은 캘린더에 적힌 일정이 없어요' });
  }

  items.push({ kind: 'label', text: PLANNER_TODO_LABEL });
  var todos = sortTodos_(planner.todos);
  if (todos.length) {
    for (var j = 0; j < todos.length; j++) {
      items.push({ kind: 'todo', text: todoLine_(todos[j]), done: !!todos[j].done });
    }
  } else {
    items.push({ kind: 'empty', text: '할일이 없어요. 앱에서 추가하면 이 자리에 나타납니다' });
  }

  items.push({ kind: 'rule' });
  items.push({ kind: 'journal', text: JOURNAL_HEADING });
  return items;
}

/** 플래너 줄 꾸미기 (실패해도 저장을 막지 않음) */
function stylePlannerElement_(para, item) {
  try {
    if (item.kind === 'title') {
      para.setSpacingBefore(12);
      para.setSpacingAfter(4);
      para.editAsText().setBold(true).setFontSize(13).setForegroundColor(PLANNER_TITLE_COLOR);
    } else if (item.kind === 'label') {
      para.setSpacingBefore(8);
      para.setSpacingAfter(3);
      para.editAsText().setBold(true).setFontSize(9.5).setForegroundColor(PLANNER_LABEL_COLOR);
    } else if (item.kind === 'journal') {
      para.setSpacingBefore(4);
      para.setSpacingAfter(2);
      para.editAsText().setBold(true).setFontSize(12).setForegroundColor(PLANNER_TITLE_COLOR);
    } else if (item.kind === 'empty') {
      para.setSpacingBefore(0);
      para.setSpacingAfter(6);
      para.editAsText().setFontSize(9.5).setItalic(true).setForegroundColor(PLANNER_EMPTY_COLOR);
    } else if (item.kind === 'schedule') {
      para.setSpacingBefore(0);
      para.setSpacingAfter(2);
      para.setLineSpacing(1.2);
      para.editAsText()
        .setFontSize(10.5)
        .setForegroundColor(BODY_COLOR)
        .setBackgroundColor(PLANNER_SCHEDULE_BG);
    } else if (item.kind === 'todo') {
      para.setSpacingBefore(0);
      para.setSpacingAfter(2);
      para.setLineSpacing(1.2);
      var text = para.editAsText();
      text.setFontSize(10.5).setBackgroundColor(PLANNER_TODO_BG);
      if (item.done) {
        text.setForegroundColor(PLANNER_DONE_COLOR);
        text.setStrikethrough(true);
      } else {
        text.setForegroundColor(BODY_COLOR);
        text.setStrikethrough(false);
      }
    }
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 할일 한 줄 → `[ ]  A  워터픽 수령 확인` / `[v]  A  기타레슨비 입금  (09:25 완료)` */
function todoLine_(todo) {
  var mark = (todo && todo.done) ? '[v]' : '[ ]';
  var priority = normalizePriority_(todo && todo.priority);
  var text = String((todo && todo.text) || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  var doneAt = cleanTime_(todo && todo.doneAt);

  var line = mark + '  ' + priority + '  ' + text;
  if (todo && todo.done) line += doneAt ? '  (' + doneAt + ' 완료)' : '  (완료)';
  return line;
}

/** 문서의 할일 줄을 읽습니다. (할일이 아니면 null) */
function parseTodoLine_(line) {
  var s = String(line === undefined || line === null ? '' : line).replace(/^\s+|\s+$/g, '');
  var m = s.match(/^\[([ xXvV✓✔])\]\s*(.*)$/);
  if (!m) return null;

  var done = /[xXvV✓✔]/.test(m[1]);
  var rest = String(m[2] || '');

  var priority = 'B';
  var pm = rest.match(/^([ABC])\s+(.*)$/);
  if (pm) {
    priority = pm[1];
    rest = pm[2];
  }

  var doneAt = '';
  var dm = rest.match(/\s*\((\d{1,2}:\d{2})\s*완료\)\s*$/);
  if (dm) {
    doneAt = padTime_(dm[1]);
    rest = rest.substring(0, rest.length - dm[0].length);
  } else {
    rest = rest.replace(/\s*\(\s*완료\s*\)\s*$/, '');
  }

  rest = normalizeText_(rest);
  if (!rest) return null;
  return { priority: priority, text: rest, done: done, doneAt: doneAt };
}

/** 스케줄 한 줄 → `15:00  제목 (장소)` / 업무 일정은 `10:00  [업무] 제목 (장소)` */
function scheduleLine_(event) {
  var time = String((event && event.time) || '').replace(/^\s+|\s+$/g, '') || '종일';
  var parts = splitWorkTag_(String((event && event.title) || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''));
  var isWork = !!(event && event.isWork) || parts.isWork;
  var title = parts.title || '(제목 없음)';
  var location = String((event && event.location) || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');

  var line = time + '  ' + (isWork ? WORK_TAG_PREFIX : '') + title;
  if (location) line += ' (' + location + ')';
  return line;
}

/** 문서의 스케줄 줄을 읽습니다. (일정이 아니면 null) */
function parseScheduleLine_(line) {
  var s = String(line === undefined || line === null ? '' : line).replace(/^\s+|\s+$/g, '');
  var m = s.match(/^(종일|\d{1,2}:\d{2})\s+(.+)$/);
  if (!m) return null;

  var time = (m[1] === '종일') ? '종일' : padTime_(m[1]);
  var rest = String(m[2] || '').replace(/^\s+|\s+$/g, '');

  var location = '';
  var lm = rest.match(/\s*\(([^()]*)\)\s*$/);
  if (lm) {
    location = String(lm[1] || '').replace(/^\s+|\s+$/g, '');
    rest = rest.substring(0, rest.length - lm[0].length).replace(/^\s+|\s+$/g, '');
  }

  // 앞에 붙은 [업무] 이름표는 떼어 내고 업무 일정으로 표시합니다. (다시 쓸 때 접두사가 겹치지 않음)
  var parts = splitWorkTag_(rest);
  if (!parts.title) return null;
  return {
    time: time,
    title: parts.title,
    location: location,
    isWork: parts.isWork,
    calendar: parts.isWork ? 'work' : 'primary'
  };
}

/**
 * 제목 앞의 [업무] 이름표를 떼어 내고, 업무 일정인지 함께 알려 줍니다.
 * @return {{isWork: boolean, title: string}}
 */
function splitWorkTag_(title) {
  var s = String(title === undefined || title === null ? '' : title);
  var m = s.match(/^\s*\[\s*업무\s*\]\s*([\s\S]*)$/);
  if (!m) return { isWork: false, title: s.replace(/^\s+|\s+$/g, '') };
  return { isWork: true, title: String(m[1] || '').replace(/^\s+|\s+$/g, '') };
}

/** 아직 안 한 할일을 먼저, 끝난 할일을 뒤에 (각각 적은 순서 그대로) */
function sortTodos_(todos) {
  var arr = todos || [];
  var out = [];
  var i;
  for (i = 0; i < arr.length; i++) {
    if (!arr[i].done) out.push(arr[i]);
  }
  for (i = 0; i < arr.length; i++) {
    if (arr[i].done) out.push(arr[i]);
  }
  return out;
}

/** 두 스케줄 목록이 같은지 (시각·제목·장소) */
function sameSchedule_(a, b) {
  var left = a || [];
  var right = b || [];
  if (left.length !== right.length) return false;
  for (var i = 0; i < left.length; i++) {
    var x = left[i] || {};
    var y = right[i] || {};
    if (String(x.time || '') !== String(y.time || '')) return false;
    if (!!x.isWork !== !!y.isWork) return false;
    if (String(x.title || '') !== String(y.title || '')) return false;
    if (String(x.location || '') !== String(y.location || '')) return false;
  }
  return true;
}

/** 할일 찾기 — 글자(우선) → 순번(보조) */
function findTodoIndex_(todos, text, priority, index) {
  var list = todos || [];
  var key = normalizeText_(text);
  var prio = priority ? normalizePriority_(priority) : '';
  var i;

  if (key) {
    for (i = 0; i < list.length; i++) {
      if (normalizeText_(list[i].text) !== key) continue;
      if (prio && list[i].priority !== prio) continue;
      return i;
    }
    for (i = 0; i < list.length; i++) {
      if (normalizeText_(list[i].text) === key) return i;
    }
  }

  var at = Number(index);
  if (isFinite(at) && at >= 0 && at < list.length) return at;
  return -1;
}

/** 플래너 섹션 제목인지 */
function isPlannerHeading_(text) {
  return normalizeText_(text) === PLANNER_HEADING;
}

/** '저널 기록' 제목인지 */
function isJournalHeading_(text) {
  return normalizeText_(text) === JOURNAL_HEADING;
}

/** 플래너 섹션을 처음 넣을 자리 — 날짜 헤더(키커·제목·구분선) 바로 아래 */
function insertionIndexForPlanner_(body) {
  var total = body.getNumChildren();
  var idx = findParagraphIndex_(body, function (text) {
    return String(text || '').replace(/^\s+/, '').indexOf('JOURNAL · ') === 0;
  });
  if (idx < 0) return 0;

  var at = idx + 1; // 날짜 제목 줄
  if (at < total && body.getChild(at).getType() === DocumentApp.ElementType.PARAGRAPH) at += 1;
  if (at < total && body.getChild(at).getType() === DocumentApp.ElementType.HORIZONTAL_RULE) at += 1;
  if (at > total) at = total;
  return at;
}


/* ==========================================================================
 * 8. 플래너 — 앱에서 오는 요청
 * ========================================================================== */

/** 할일 추가 (한 개 또는 여러 개) */
function addPlannerTodos(payload) {
  payload = payload || {};
  return updatePlannerWithDoc_(function (planner, nowHHmm) {
    var items = (payload.items instanceof Array) ? payload.items : [];
    if (!items.length) {
      items = [{ text: payload.text, priority: payload.priority, done: payload.done, doneAt: payload.doneAt }];
    }

    var added = 0;
    for (var i = 0; i < items.length; i++) {
      var item = items[i] || {};
      var text = cleanTodoText_(item.text);
      if (!text) continue;
      if (planner.todos.length >= MAX_TODOS) {
        return { error: '할일은 하루 ' + MAX_TODOS + '개까지 둘 수 있어요.' };
      }
      if (findTodoIndex_(planner.todos, text, item.priority, -1) >= 0) continue; // 같은 할일은 한 번만
      planner.todos.push({
        priority: normalizePriority_(item.priority),
        text: text,
        done: !!item.done,
        doneAt: item.done ? (cleanTime_(item.doneAt) || nowHHmm) : ''
      });
      added += 1;
    }
    return { added: added };
  });
}

/** 할일 체크/해제 — 체크하면 지금 시각을 완료 시각으로 적습니다. */
function togglePlannerTodo(payload) {
  payload = payload || {};
  return updatePlannerWithDoc_(function (planner, nowHHmm) {
    var idx = findTodoIndex_(planner.todos, payload.text, payload.priority, payload.index);
    if (idx < 0) return { error: TODO_NOT_FOUND };

    var todo = planner.todos[idx];
    var want = (payload.done === undefined || payload.done === null) ? !todo.done : !!payload.done;
    todo.done = want;
    todo.doneAt = want ? nowHHmm : '';
    return { changed: true };
  });
}

/** 할일 지우기 */
function deletePlannerTodo(payload) {
  payload = payload || {};
  return updatePlannerWithDoc_(function (planner) {
    var idx = findTodoIndex_(planner.todos, payload.text, payload.priority, payload.index);
    if (idx < 0) return { error: TODO_NOT_FOUND };

    planner.todos.splice(idx, 1);
    return { changed: true };
  });
}

/** 문서에서 할일을 찾지 못했을 때의 안내 */
var TODO_NOT_FOUND = '그 할일을 문서에서 찾지 못했어요. 잠시 뒤 다시 해 보세요.';

/** 할일을 바꾸고 문서에 다시 씁니다. (잠금 → 문서 준비 → 읽기 → 바꾸기 → 쓰기) */
function updatePlannerWithDoc_(mutateFn) {
  var lock = LockService.getUserLock();
  var locked = false;
  try { locked = lock.tryLock(30000); } catch (eLock) { locked = false; }
  if (!locked) {
    return { ok: false, planner: null, docUrl: '', error: '다른 작업이 진행 중이에요. 잠시 뒤 다시 시도해 주세요.' };
  }

  try {
    var now = new Date();
    var dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
    var nowHHmm = Utilities.formatDate(now, TIMEZONE, 'HH:mm');

    var doc = ensureTodayDoc_(dateStr);
    var planner = mergePlanner_(dateStr, readPlannerBlock_(doc), readCalendarEvents_(dateStr), nowHHmm);

    var result = mutateFn ? mutateFn(planner, nowHHmm) : null;
    if (result && result.error) {
      var failed = publicPlanner_(planner, nowHHmm);
      failed.docUrl = doc ? doc.getUrl() : '';
      return { ok: false, planner: failed, docUrl: failed.docUrl, error: result.error };
    }

    writePlannerBlock_(doc, dateStr, planner);

    var docUrl = doc ? doc.getUrl() : '';
    try { if (doc) doc.saveAndClose(); } catch (eSave) { /* 무시 */ }

    var out = publicPlanner_(planner, nowHHmm);
    out.docUrl = docUrl;
    out.docExists = true;
    return { ok: true, planner: out, docUrl: docUrl, error: '' };
  } catch (err) {
    return { ok: false, planner: null, docUrl: '', error: errorMessage_(err) };
  } finally {
    try { lock.releaseLock(); } catch (eRel) { /* 이미 풀렸으면 무시 */ }
  }
}

/**
 * 오늘 문서 주소를 돌려줍니다. 문서가 아직 없으면 만들어서 돌려줍니다.
 * (앱의 "오늘 문서" 버튼용 — 기록을 쓰기 전에도 문서를 바로 열 수 있게)
 */
function getTodayDocUrl() {
  var lock = LockService.getUserLock();
  var locked = false;
  try { locked = lock.tryLock(30000); } catch (eLock) { locked = false; }
  if (!locked) {
    return { ok: false, docUrl: '', error: '다른 작업이 진행 중이에요. 잠시 뒤 다시 시도해 주세요.' };
  }
  try {
    var now = new Date();
    var dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
    var doc = ensureTodayDoc_(dateStr);
    // 문서만 만들고 열면 스케줄·할일 섹션이 비어 보이므로, 열기 전에 플래너를 채웁니다.
    if (doc) {
      try { syncPlannerForDoc_(doc, dateStr, Utilities.formatDate(now, TIMEZONE, 'HH:mm'), false); } catch (eSync) { /* 무시 */ }
    }
    var docUrl = doc ? doc.getUrl() : '';
    try { if (doc) doc.saveAndClose(); } catch (eSave) { /* 무시 */ }
    return { ok: !!docUrl, dateStr: dateStr, docUrl: docUrl, error: docUrl ? '' : '오늘 문서를 만들지 못했어요.' };
  } catch (err) {
    return { ok: false, docUrl: '', error: errorMessage_(err) };
  } finally {
    try { lock.releaseLock(); } catch (eRel) { /* 이미 풀렸으면 무시 */ }
  }
}

/** 지난 날(어제 등) 기록 읽기 — 읽기만 합니다. */
function getDayEntries(payload) {
  try {
    payload = payload || {};
    var dateStr = cleanDate_(payload.date);
    if (!dateStr) dateStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');

    var doc = findDocByDate_(dateStr);
    var entries = doc ? readEntries_(doc) : [];

    return {
      ok: true,
      dateStr: dateStr,
      weekday: weekdayKo_(dateStr),
      docUrl: doc ? doc.getUrl() : '',
      entryCount: entries.totalCount || entries.length,
      entries: entries,
      error: ''
    };
  } catch (err) {
    return { ok: false, dateStr: '', weekday: '', docUrl: '', entryCount: 0, entries: [], error: errorMessage_(err) };
  }
}

/** 어제 날짜와 어제 문서 주소 (상태 응답에 함께) */
function yesterdayInfo_(dateStr) {
  try {
    var base = new Date(String(dateStr) + 'T00:00:00+09:00');
    if (isNaN(base.getTime())) return null;
    var yStr = Utilities.formatDate(new Date(base.getTime() - 24 * 3600 * 1000), TIMEZONE, 'yyyy-MM-dd');
    var doc = findDocByDate_(yStr);
    return { dateStr: yStr, weekday: weekdayKo_(yStr), docUrl: doc ? doc.getUrl() : '' };
  } catch (e) {
    return null;
  }
}


/* ==========================================================================
 * 9. 작은 도우미들
 * ========================================================================== */

/** 글자만 남기고 공백 정리 */
function normalizeText_(value) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/\s+/g, ' ')
    .replace(/^\s+|\s+$/g, '');
}

/** 우선순위 A/B/C 로 정리 (모르면 B) */
function normalizePriority_(value) {
  var p = String(value === undefined || value === null ? '' : value).replace(/\s+/g, '').toUpperCase();
  for (var i = 0; i < PRIORITIES.length; i++) {
    if (PRIORITIES[i] === p) return p;
  }
  return 'B';
}

/** 할일 글자 정리 */
function cleanTodoText_(value) {
  var text = normalizeText_(value).replace(/^\[[ xXvV✓✔]\]\s*/, ''); // 앞에 붙은 체크 표시는 떼어 냄
  if (text.length > MAX_TODO_LENGTH) text = text.substring(0, MAX_TODO_LENGTH);
  return text;
}

/** '9:5' 같은 표기를 '09:05' 로 (형식이 아니면 빈 문자열) */
function cleanTime_(value) {
  var s = String(value === undefined || value === null ? '' : value).replace(/^\s+|\s+$/g, '');
  var m = s.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return '';

  var h = Number(m[1]);
  var mi = Number(m[2]);
  if (!(h >= 0 && h <= 23) || !(mi >= 0 && mi <= 59)) return '';
  return (h < 10 ? '0' + h : String(h)) + ':' + (mi < 10 ? '0' + mi : String(mi));
}

/** '9:05' → '09:05' (이미 맞으면 그대로) */
function padTime_(value) {
  return cleanTime_(value) || String(value || '').replace(/^\s+|\s+$/g, '');
}

/** 'YYYY-MM-DD' 인지 확인 (2월 30일 같은 날짜도 걸러 냅니다) */
function cleanDate_(value) {
  var s = normalizeText_(value);
  var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';

  var y = Number(m[1]);
  var mo = Number(m[2]);
  var d = Number(m[3]);
  if (!(y >= 1970 && y <= 2200) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)) return '';

  var check = new Date(Date.UTC(y, mo - 1, d));
  if (isNaN(check.getTime()) || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return '';
  return s;
}

/** "data:image/jpeg;base64,AAAA..." → "AAAA..." (이미 순수 base64면 공백만 제거) */
function stripDataUrl_(value) {
  if (value === undefined || value === null) return '';
  var s = String(value);
  if (!s) return '';

  var comma = s.indexOf(',');
  if (s.indexOf('data:') === 0 && comma >= 0) {
    return s.substring(comma + 1).replace(/\s/g, '');
  }
  return s.replace(/\s/g, '');
}

/** '2026-11-26' → '목' (한국 시간 기준 요일) */
function weekdayKo_(dateStr) {
  var names = ['일', '월', '화', '수', '목', '금', '토'];
  try {
    var d = new Date(String(dateStr) + 'T00:00:00Z');
    if (isNaN(d.getTime())) return '';
    return names[d.getUTCDay()];
  } catch (e) {
    return '';
  }
}

/** 오류 객체에서 사람이 읽을 메시지를 꺼냅니다. */
function errorMessage_(err) {
  if (!err) return '알 수 없는 오류가 발생했어요.';
  if (typeof err === 'string') return err;
  if (err.message) return String(err.message);
  return String(err);
}
