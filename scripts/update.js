import fs from 'node:fs/promises';
import path from 'node:path';

const SOURCE_URL = (process.env.SOURCE_URL || '').trim();
const OUTPUT_FILE = process.env.OUTPUT_FILE || 'data/poltava.json';
const TIME_ZONE = 'Europe/Kyiv';

function getTzOffsetMinutes(date, timeZone) {
  const dtf = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = Object.fromEntries(
    dtf.formatToParts(date)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, Number(p.value)])
  );

  const hour = parts.hour === 24 ? 0 : parts.hour;
  const asUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day, hour, parts.minute, parts.second);
  return Math.round((asUtcMs - date.getTime()) / 60000);
}

function getKyivStartOfDayTimestamp(now = new Date(), dayOffset = 0) {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });

  const parts = Object.fromEntries(
    dtf.formatToParts(now)
      .filter((p) => p.type !== 'literal')
      .map((p) => [p.type, Number(p.value)])
  );

  const midnightUtcGuess = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + dayOffset, 0, 0, 0));
  const offsetMinutes = getTzOffsetMinutes(midnightUtcGuess, TIME_ZONE);
  return Math.floor((midnightUtcGuess.getTime() - offsetMinutes * 60000) / 1000);
}

async function fetchWithTimeout(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ScheduleUpdateBot/1.0)',
        'Accept': 'application/json,text/plain,*/*',
        'Cache-Control': 'no-cache',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function normalizeJsonPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Источник вернул невалидный JSON');
  }

  const todayTs = String(getKyivStartOfDayTimestamp(new Date(), 0));
  const tomorrowTs = String(getKyivStartOfDayTimestamp(new Date(), 1));

  if (raw.fact?.data && typeof raw.fact.data === 'object') {
    const dayKeys = Object.keys(raw.fact.data);
    if (dayKeys.length === 0) {
      throw new Error('В raw.fact.data нет ни одного дня');
    }

    const firstBlock = raw.fact.data[dayKeys[0]];
    if (!firstBlock || !firstBlock['GPV2.1']) {
      throw new Error('В данных отсутствует очередь GPV2.1');
    }

    return {
      source: SOURCE_URL,
      updated_at: new Date().toISOString(),
      kyiv_today_ts: todayTs,
      kyiv_tomorrow_ts: tomorrowTs,
      fact: raw.fact,
    };
  }

  return {
    source: SOURCE_URL,
    updated_at: new Date().toISOString(),
    kyiv_today_ts: todayTs,
    kyiv_tomorrow_ts: tomorrowTs,
    data: raw,
  };
}

async function main() {
  if (!SOURCE_URL) {
    throw new Error('Не задана переменная окружения SOURCE_URL');
  }

  const res = await fetchWithTimeout(SOURCE_URL, 20000);
  const text = await res.text();
  console.log(`[UPDATE] HTTP ${res.status}, bytes=${text.length}`);

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} при запросе ${SOURCE_URL}`);
  }

  const parsed = JSON.parse(text);
  const payload = normalizeJsonPayload(parsed);

  const absOutput = path.resolve(OUTPUT_FILE);
  await fs.mkdir(path.dirname(absOutput), { recursive: true });
  await fs.writeFile(absOutput, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`[OK] Записан ${OUTPUT_FILE}, today=${payload.kyiv_today_ts}, tomorrow=${payload.kyiv_tomorrow_ts}`);
}

main().catch((err) => {
  console.error('[ERR]', err.message);
  if (err.cause) console.error('[CAUSE]', err.cause);
  process.exit(1);
});
