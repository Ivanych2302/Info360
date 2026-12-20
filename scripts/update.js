const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const OUT_FILE = path.join(__dirname, '..', 'data', 'poltava.json');
const SOURCE_URL = 'https://www.poe.pl.ua/customs/dynamic-unloading-info.php';
const TIME_ZONE = 'Europe/Kyiv';

const QUEUES = [
  'GPV1.1', 'GPV1.2',
  'GPV2.1', 'GPV2.2',
  'GPV3.1', 'GPV3.2',
  'GPV4.1', 'GPV4.2',
  'GPV5.1', 'GPV5.2',
  'GPV6.1', 'GPV6.2',
];

const PRESET_BASE = {
  days: {
    '1': 'Понеділок',
    '2': 'Вівторок',
    '3': 'Середа',
    '4': 'Четвер',
    '5': "П'ятниця",
    '6': 'Субота',
    '7': 'Неділя',
  },
  days_mini: {
    '1': 'Пн',
    '2': 'Вт',
    '3': 'Ср',
    '4': 'Чт',
    '5': 'Пт',
    '6': 'Сб',
    '7': 'Нд',
  },
  sch_names: {
    'GPV1.1': 'Черга 1.1',
    'GPV1.2': 'Черга 1.2',
    'GPV2.1': 'Черга 2.1',
    'GPV2.2': 'Черга 2.2',
    'GPV3.1': 'Черга 3.1',
    'GPV3.2': 'Черга 3.2',
    'GPV4.1': 'Черга 4.1',
    'GPV4.2': 'Черга 4.2',
    'GPV5.1': 'Черга 5.1',
    'GPV5.2': 'Черга 5.2',
    'GPV6.1': 'Черга 6.1',
    'GPV6.2': 'Черга 6.2',
  },
  time_zone: Object.fromEntries(
    Array.from({ length: 24 }, (_, idx) => {
      const h = idx + 1;
      const a = String(idx).padStart(2, '0');
      const b = String(h).padStart(2, '0');
      return [String(h), [`${a}-${b}`, `${a}:00`, `${b}:00`]];
    })
  ),
  time_type: {
    yes: 'Світло є',
    maybe: 'Можливо відключення',
    no: 'Світла немає',
    first: 'Світла не буде перші 30 хв.',
    second: 'Світла не буде другі 30 хв',
    mfirst: 'Світла можливо не буде перші 30 хв.',
    msecond: 'Світла можливо не буде другі 30 хв',
  },
  data: Object.fromEntries(
    QUEUES.map((q) => [
      q,
      { '1': {}, '2': {}, '3': {}, '4': {}, '5': {}, '6': {}, '7': {} },
    ])
  ),
};

function sha256(objOrStr) {
  const str = typeof objOrStr === 'string' ? objOrStr : JSON.stringify(objOrStr);
  return crypto.createHash('sha256').update(str).digest('hex');
}

function getKyivParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour === '24' ? '0' : map.hour),
    minute: Number(map.minute),
  };
}

function formatKyivUpdateDate(date = new Date()) {
  const p = getKyivParts(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(p.day)}.${pad(p.month)}.${p.year} ${pad(p.hour)}:${pad(p.minute)}`;
}

// Преобразует "20-12-2026" -> начало суток (00:00:00 UTC) в секундах
function parseDateToUnixSec(dateStr) {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const parts = dateStr.trim().split('-');
  if (parts.length !== 3) return null;
  const day = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const year = Number(parts[2]);
  if (!day || month < 0 || !year) return null;
  return Math.floor(Date.UTC(year, month, day, 0, 0, 0) / 1000);
}

function resolveTargetQueues(rawQueue) {
  if (rawQueue === null || rawQueue === undefined || rawQueue === '') {
    return QUEUES;
  }
  const clean = String(rawQueue).trim().replace(/^GPV/i, '');
  if (QUEUES.includes(`GPV${clean}`)) {
    return [`GPV${clean}`];
  }
  const matched = QUEUES.filter((q) => q.startsWith(`GPV${clean}.`));
  return matched.length > 0 ? matched : QUEUES;
}

function createEmptyDayHours() {
  const day = {};
  for (const q of QUEUES) {
    day[q] = {};
    for (let h = 1; h <= 24; h++) {
      day[q][String(h)] = 'yes';
    }
  }
  return day;
}

function mergeHourState(current, hitFirstHalf, hitSecondHalf) {
  const hasFirst = current === 'no' || current === 'first' || hitFirstHalf;
  const hasSecond = current === 'no' || current === 'second' || hitSecondHalf;

  if (hasFirst && hasSecond) return 'no';
  if (hasFirst) return 'first';
  if (hasSecond) return 'second';
  return 'yes';
}

function buildOutputPayload(records, existingData = null) {
  const now = new Date();
  const nowIso = now.toISOString();
  const updateStr = formatKyivUpdateDate(now);

  const factData = {};
  const notesSet = new Set();
  const touchedTimestamps = [];

  for (const item of records) {
    const ts = parseDateToUnixSec(item.unloaddata);
    if (!ts) continue;

    const tsKey = String(ts);
    if (!factData[tsKey]) {
      factData[tsKey] = createEmptyDayHours();
    }
    if (!touchedTimestamps.includes(tsKey)) {
      touchedTimestamps.push(tsKey);
    }

    const isGop = String(item.unloadingtypename || '').trim().toUpperCase() === 'ГОП';
    if (!isGop) {
      const beginMin = Number(item.beginhour || 0) * 60 + Number(item.beginminute || 0);
      const rawEndMin = Number(item.endhour || 0) * 60 + Number(item.endminute || 0);
      const endMin = rawEndMin === 23 * 60 + 59 ? 24 * 60 : rawEndMin;

      const targetQueues = resolveTargetQueues(item.unloading_queue_number);

      for (let h = 1; h <= 24; h++) {
        const hourStart = (h - 1) * 60;
        const halfHourMid = hourStart + 30;
        const hourEnd = h * 60;

        const hitFirstHalf = beginMin < halfHourMid && endMin > hourStart;
        const hitSecondHalf = beginMin < hourEnd && endMin > halfHourMid;

        if (!hitFirstHalf && !hitSecondHalf) continue;

        for (const q of targetQueues) {
          const prevVal = factData[tsKey][q]?.[String(h)] || 'yes';
          factData[tsKey][q][String(h)] = mergeHourState(prevVal, hitFirstHalf, hitSecondHalf);
        }
      }
    }

    const lineParts = [];
    if (item.unloadingtypename) lineParts.push(item.unloadingtypename);
    if (item.unloading_queue_number !== undefined && item.unloading_queue_number !== null) {
      lineParts.push(`черга ${item.unloading_queue_number}`);
    }
    if (item.note) lineParts.push(item.note);
    if (item.unloadingreasonname) lineParts.push(`(${item.unloadingreasonname})`);
    if (lineParts.length > 0) {
      notesSet.add(lineParts.join(' — '));
    }
  }

  const kyivToday = getKyivParts(now);
  const fallbackTodayTs = Math.floor(Date.UTC(kyivToday.year, kyivToday.month - 1, kyivToday.day) / 1000);

  touchedTimestamps.sort((a, b) => Number(a) - Number(b));
  const todayTs = touchedTimestamps.length > 0 ? Number(touchedTimestamps[0]) : fallbackTodayTs;

  const attentionText = notesSet.size > 0
    ? Array.from(notesSet).join('\n')
    : 'Дані оновлено безпосередньо з джерела poe.pl.ua.';

  const contentHash = sha256(factData);
  const attentionHash = sha256(attentionText);
  const prevAttempt = Number(existingData?.lastUpdateStatus?.attempt || 0);

  return {
    regionId: 'poltava',
    lastUpdated: nowIso,
    fact: {
      data: factData,
      update: updateStr,
      today: todayTs,
    },
    preset: {
      ...PRESET_BASE,
      updateFact: updateStr,
    },
    attention: {
      text: attentionText,
    },
    lastUpdateStatus: {
      status: 'parsed',
      ok: true,
      code: 200,
      message: null,
      at: nowIso,
      attempt: prevAttempt + 1,
    },
    meta: {
      schemaVersion: '1.0.0',
      contentHash,
      attentionHash,
    },
    regionAffiliation: 'Полтава та обл.',
  };
}

function readExistingSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function main() {
  const existing = readExistingSafe(OUT_FILE);

  const res = await fetch(SOURCE_URL, {
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'Accept': 'application/json, text/plain, */*',
    },
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${SOURCE_URL}`);
  }

  const rawText = await res.text();
  if (!rawText || rawText.trim().length < 2) {
    throw new Error('Empty response from PoE endpoint');
  }

  const records = JSON.parse(rawText);
  if (!Array.isArray(records)) {
    throw new Error('Expected JSON array from PoE endpoint');
  }

  const payload = buildOutputPayload(records, existing);

  if (
    existing &&
    existing.meta?.contentHash === payload.meta.contentHash &&
    existing.meta?.attentionHash === payload.meta.attentionHash &&
    existing.fact?.data &&
    Object.keys(existing.fact.data).length > 0
  ) {
    console.log(`[NOCHANGE] Hash unchanged (today=${payload.fact.today})`);
    return;
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = `${OUT_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, OUT_FILE);

  console.log(`[OK] Wrote schedule to ${OUT_FILE} (today=${payload.fact.today})`);
}

main().catch((err) => {
  console.error('[ERR]', err.message);
  process.exit(1);
});
