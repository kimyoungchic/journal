/**
 * 저널 (Daily Journal) — Google Drive 저널 웹앱
 * ==========================================================================
 * 저장 구조 (내 드라이브)
 *   저널/
 *     └ {YYYY}/
 *         ├ {YYYY-MM-DD}          ← 하루 1개의 Google 문서 (그날 첫 기록 때 자동 생성)
 *         └ media/
 *             └ {YYYY-MM-DD}_{HHmmss}.webm   ← 음성 메모 파일
 *
 * · 모든 시간은 Asia/Seoul(한국 시간) 기준입니다.
 * · 앱에서 저장할 때마다 오늘 문서의 "맨 끝"에 HH:mm 시간과 함께 기록이 덧붙습니다.
 * · 그날 문서를 처음 만들 때 다이어리 서식을 입힙니다.
 *     종이 배경(#FFFDF9) · 넉넉한 여백 · 상단 날짜 헤더 · 시간 소제목 · 은은한 구분선
 * ==========================================================================
 */

/** 최상위 폴더 이름 */
var ROOT_FOLDER_NAME = '저널';
/** 음성 메모를 보관할 하위 폴더 이름 (연도 폴더 아래) */
var MEDIA_FOLDER_NAME = 'media';
/** 시간대 */
var TIMEZONE = 'Asia/Seoul';
/** 문서에 넣을 사진의 최대 가로 폭(pt) — PC A4 문서에서도 페이지를 덮지 않도록 */
var MAX_IMAGE_WIDTH = 360;
/** 문서에 넣을 사진의 최대 세로 높이(pt) — 세로로 긴 사진이 페이지를 다 차지하지 않도록 */
var MAX_IMAGE_HEIGHT = 420;
/** 한 번에 저장할 수 있는 사진 장수 */
var MAX_IMAGES_PER_ENTRY = 8;
/** 한 번에 저장할 수 있는 글자 수(안전 장치) */
var MAX_TEXT_LENGTH = 20000;
/** 다이어리 종이 배경색 (따뜻한 미색) */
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
/** 오늘 문서에서 앱 화면에 보여줄 최근 기록 개수 */
var RECENT_ENTRY_LIMIT = 5;
/** GitHub Pages 앱 주소 (안내 페이지에 표시) */
var PAGES_URL = 'https://kimyoungchic.github.io/journal/';


/* ==========================================================================
 * 웹앱 진입점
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
  if (action === 'status' || action === 'gettodaystatus' || action === 'ping') {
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
    action = (payload.text !== undefined || payload.images !== undefined || payload.audio !== undefined) ? 'save' : 'help';
  }

  try {
    if (action === 'status' || action === 'gettodaystatus' || action === 'ping') {
      return jsonOutput_(getTodayStatus());
    }
    if (action === 'save' || action === 'savejournalentry') {
      return jsonOutput_(saveJournalEntry(payload));
    }
    if (action === 'help') {
      return jsonOutput_({ ok: true, service: '저널', actions: ['status', 'save'], message: 'POST 로 {action, text, images, audio} 를 보내 주세요.' });
    }
    return jsonOutput_({ ok: false, error: '알 수 없는 요청이에요: ' + action });
  } catch (err2) {
    return jsonOutput_({ ok: false, error: errorMessage_(err2) });
  }
}

/**
 * 요청에서 action 이름을 꺼냅니다. (?action=, ?fn=, body.action 등)
 */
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
    '<p class="small">이 주소를 아는 사람은 누구나 내 드라이브에 기록을 보낼 수 있어요. 다른 사람에게 알려 주지 마세요.</p>',
    '</div></body></html>'
  ].join('');
}


/* ==========================================================================
 * 조회
 * ========================================================================== */

/**
 * 오늘 날짜, 오늘 문서 주소, 오늘 문서의 최근 기록을 돌려줍니다.
 * 읽기 전용입니다. (폴더나 문서를 새로 만들지 않습니다)
 *
 * @return {Object} { ok, dateStr, weekday, docUrl, entryCount, entries[], serverTime, error }
 */
function getTodayStatus() {
  try {
    var now = new Date();
    var dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
    var yearStr = dateStr.substring(0, 4);

    var doc = null;
    var duplicates = 0;
    var root = findSubFolder_(null, ROOT_FOLDER_NAME); // null -> 내 드라이브
    if (root) {
      var yearFolder = findSubFolder_(root, yearStr);
      if (yearFolder) {
        var info = findDocInfo_(yearFolder, dateStr);
        doc = info.doc;
        duplicates = info.duplicates;
      }
    }

    var entries = doc ? readEntries_(doc) : [];

    return {
      ok: true,
      dateStr: dateStr,
      weekday: weekdayKo_(dateStr),
      docUrl: doc ? doc.getUrl() : '',
      entryCount: entries.length,
      entries: entries,
      duplicateDocs: duplicates,
      serverTime: Utilities.formatDate(now, TIMEZONE, 'HH:mm')
    };
  } catch (err) {
    return {
      ok: false,
      dateStr: '',
      weekday: '',
      docUrl: '',
      entryCount: 0,
      entries: [],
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

  try {
    var body = doc.getBody();
    var total = body.getNumChildren();

    for (var i = 0; i < total; i++) {
      var child = body.getChild(i);
      var type = child.getType();

      if (type === DocumentApp.ElementType.PARAGRAPH) {
        var para = child.asParagraph();
        var text = para.getText();

        // 이 단락 안에 들어 있는 사진 수 (appendImage 는 사진을 담은 단락을 만듭니다)
        var imageCount = 0;
        try {
          for (var k = 0; k < para.getNumChildren(); k++) {
            if (para.getChild(k).getType() === DocumentApp.ElementType.INLINE_IMAGE) imageCount += 1;
          }
        } catch (eImg) { imageCount = 0; }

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
      } else if (type === DocumentApp.ElementType.INLINE_IMAGE) {
        if (current) current.photos += 1;
      }
    }
  } catch (err) {
    // 읽기 실패는 치명적이지 않습니다. 지금까지 읽은 것만 돌려줍니다.
  }

  // 미리보기 길이 정리
  for (var j = 0; j < entries.length; j++) {
    var t = entries[j].text || '';
    if (t.length > 160) entries[j].text = t.substring(0, 160) + '…';
  }

  // 최신 RECENT_ENTRY_LIMIT 개만, 최신이 앞으로
  return entries.slice(Math.max(0, entries.length - RECENT_ENTRY_LIMIT)).reverse();
}


/* ==========================================================================
 * 저장
 * ========================================================================== */

/**
 * 오늘의 기록을 저장합니다. (앱의 "저장하기" 버튼)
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

    if (text.length > MAX_TEXT_LENGTH) {
      text = text.substring(0, MAX_TEXT_LENGTH);
    }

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
    if (!doc) {
      doc = createDoc_(yearFolder, dateStr);
    }

    // ---------- 4. 문서에 기록 덧붙이기 ----------
    var body = doc.getBody();
    var isFirstEntry = isBodyEmpty_(body);

    if (isFirstEntry) {
      // 그날 처음 만든 문서 → 다이어리 서식(종이 배경 · 여백 · 날짜 헤더 · 구분선)
      if (!hasHeader_(body)) writeHeader_(body, dateStr);
    } else {
      body.appendHorizontalRule(); // 기록과 기록 사이 은은한 구분선
    }

    var tsPara = body.appendParagraph(timeStr);
    styleTimestamp_(tsPara);

    if (text) {
      styleBodyText_(body.appendParagraph(text));
    }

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
          if (insertImage_(body, images[i])) {
            photoCount += 1;
          }
        } catch (e) {
          photoErrors += 1;
        }
      }
      if (photoErrors > 0) {
        warnings.push(photoErrors + '장의 사진을 문서에 넣지 못했어요.');
      }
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
    var preview = text;
    if (preview.length > 160) preview = preview.substring(0, 160) + '…';

    return {
      ok: true,
      dateStr: dateStr,
      timeStr: timeStr,
      docUrl: docUrl,
      savedText: preview,
      photos: photoCount,
      mediaLinks: mediaLinks,
      entry: {
        time: timeStr,
        text: preview,
        photos: photoCount,
        hasVoice: mediaLinks.length > 0
      },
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


/* ==========================================================================
 * Drive / Docs 도우미
 * ========================================================================== */

/** 실패 응답의 기본 형태 */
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
 * parent 가 null 이면 내 드라이브를 검색합니다.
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
  var bestId = null;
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
      if (!bestId || updated > bestTime) {
        bestId = file.getId();
        bestTime = updated;
      }
    }
  } catch (e) {
    // 검색 실패 → 없는 것으로 처리하고 새로 만듭니다.
  }

  var doc = null;
  if (bestId) {
    try {
      doc = DocumentApp.openById(bestId);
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

/** 문서 본문이 비어 있는지 (새로 만든 문서인지) 확인합니다. */
function isBodyEmpty_(body) {
  try {
    if (body.getText().replace(/\s/g, '') !== '') return false;
    if (body.getNumChildren() > 1) return false;
    if (body.getImages().length > 0) return false;
    if (body.getTables().length > 0) return false;
    return true;
  } catch (e) {
    return false;
  }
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


/* ==========================================================================
 * 다이어리 서식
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
    para.editAsText()
      .setBold(true)
      .setFontSize(9)
      .setForegroundColor(KICKER_COLOR);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 날짜 제목 — 진한 갈색 큰 글씨 */
function styleTitle_(para) {
  try {
    para.setSpacingBefore(0);
    para.setSpacingAfter(6);
    para.editAsText()
      .setBold(true)
      .setFontSize(20)
      .setForegroundColor(TITLE_COLOR);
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
    para.editAsText()
      .setFontSize(11)
      .setForegroundColor(BODY_COLOR);
  } catch (e) { /* 꾸미기는 선택 사항 */ }
}

/** 음성 메모 링크 — 브라운 강조, 조금 작고 기울인 글씨 */
function styleVoiceLink_(para) {
  try {
    para.setSpacingBefore(2);
    para.setSpacingAfter(10);
    para.setLineSpacing(1.3);
    para.editAsText()
      .setFontSize(10)
      .setItalic(true)
      .setForegroundColor(VOICE_LINK_COLOR);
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
  if (plain && isTimestampColor_(para)) {
    return { time: plain[1], rest: '' };
  }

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

    var newWidth = Math.max(1, Math.round(width * scale));
    var newHeight = Math.max(1, Math.round(height * scale));
    picture.setWidth(newWidth);
    picture.setHeight(newHeight);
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

  return {
    name: fileName,
    url: file.getUrl(),
    duration: Number(audio.duration || 0)
  };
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
 * 작은 도우미들
 * ========================================================================== */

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
