import fs from 'node:fs/promises';
import path from 'node:path';

const SOURCE_URL = 'https://bezsvitla.com.ua/poltavska-oblast';
const OUTPUT_FILE = 'data/poltava.json';
const QUEUES = [
  '1.1', '1.2', '2.1', '2.2',
  '3.1', '3.2', '4.1', '4.2',
  '5.1', '5.2', '6.1', '6.2',
];

function toMinutes(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  if (h === 24 && m === 0) return 1440;
  return h * 60 + m;
}

function intervalsToHoursMap(intervals) {
  // 48 получасовых слотов: 0 = свет есть, 1 = отключение
  const halfSlots = Array(48).fill(0);

  for (const raw of intervals) {
    const m = raw.match(/(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/);
    if (!m) continue;
    const start = toMinutes(m[1]);
    let end = toMinutes(m[2]);
    if (end === 23 * 60 + 59) end = 1440;
    if (end <= start) continue;

    for (let s = 0; s < 48; s++) {
      const slotStart = s * 30;
      const slotEnd = slotStart + 30;
      if (start < slotEnd && end > slotStart) {
        halfSlots[s] = 1;
      }
    }
  }

  const hoursMap = {};
  for (let h = 1; h <= 24; h++) {
    const s0 = halfSlots[(h - 1) * 2];
    const s1 = halfSlots[(h - 1) * 2 + 1];
    if (s0 === 0 && s1 === 0) hoursMap[String(h)] = 'yes';
    else if (s0 === 1 && s1 === 1) hoursMap[String(h)] = 'no';
    else if (s0 === 1 && s1 === 0) hoursMap[String(h)] = 'first';
    else hoursMap[String(h)] = 'second';
  }
  return hoursMap;
}

function parseQueuesFromHtml(html) {
  const lower = html.toLowerCase();
  if (
    lower.includes('cloudflare') ||
    lower.includes('cf-browser-verification') ||
    lower.includes('checking your browser') ||
    lower.includes('captcha')
  ) {
    throw new Error('Страница закрыта антиботом/проверкой');
  }

  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&ndash;|&mdash;/gi, '–')
    .replace(/\r/g, '');

  const foundByQueue = {};
  const queueRegex = /Черга\s+([1-6]\.[12])([\s\S]*?)(?=Черга\s+[1-6]\.[12]|Історія змін|Джерело|Примітка|$)/gi;
  let match;

  while ((match = queueRegex.exec(text)) !== null) {
    const qKey = match[1].trim();
    const block = match[2];
    const intervals = [];
    const timeRegex = /(\d{1,2}:\d{2})\s*[–-]\s*(\d{1,2}:\d{2})/g;
    let tMatch;
    while ((tMatch = timeRegex.exec(block)) !== null) {
      intervals.push(`${tMatch[1]}-${tMatch[2]}`);
    }
    foundByQueue[qKey] = intervals;
  }

  const countFound = Object.keys(foundByQueue).length;
  if (countFound < 12) {
    throw new Error(`Найдено только ${countFound}/12 очередей — верстка изменилась или пришёл не тот HTML`);
  }

  const gpvData = {};
  for (const qKey of QUEUES) {
    gpvData[`GPV${qKey}`] = intervalsToHoursMap(foundByQueue[qKey] || []);
  }
  return gpvData;
}

function getKyivTodayStartUtcTimestamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Kyiv',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const d = Number(parts.find((p) => p.type === 'day')?.value);
  return Math.floor(Date.UTC(y, m - 1, d) / 1000);
}

async function main() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  try {
    const res = await fetch(SOURCE_URL, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'uk-UA,uk;q=0.9,ru;q=0.8,en;q=0.7',
        'Cache-Control': 'no-cache',
      },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} при запросе ${SOURCE_URL}`);
    }

    const html = await res.text();
    const gpvData = parseQueuesFromHtml(html);
    const dayTs = String(getKyivTodayStartUtcTimestamp());

    const payload = {
      source: SOURCE_URL,
      updated_at: new Date().toISOString(),
      fact: {
        data: {
          [dayTs]: gpvData,
        },
      },
    };

    const absOutput = path.resolve(OUTPUT_FILE);
    await fs.mkdir(path.dirname(absOutput), { recursive: true });
    await fs.writeFile(absOutput, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`OK: записан ${OUTPUT_FILE}, ключ дня=${dayTs}`);
  } catch (err) {
    console.error('[ERR]', err.message);
    if (err.cause) console.error('[CAUSE]', err.cause);
    process.exit(1);
  } finally {
    clearTimeout(timer);
  }
}

main();
