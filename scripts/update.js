import fs from 'node:fs/promises';
import path from 'node:path';

const SOURCE_URL = 'https://bezsvitla.com.ua/poltavska-oblast';
const OUTPUT_FILE = 'poltava.json';

function parseQueuesFromHtml(html) {
  // Убираем теги, оставляя переносы строк вокруг блоков
  const text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&ndash;|&mdash;/gi, '–')
    .replace(/\r/g, '');

  const queues = {};
  const queueRegex = /Черга\s+(\d+\.\d+)([\s\S]*?)(?=Черга\s+\d+\.\d+|Історія змін|Джерело|Примітка|$)/gi;
  let match;

  while ((match = queueRegex.exec(text)) !== null) {
    const queueKey = match[1].trim();
    const block = match[2];
    const intervals = [];
    const timeRegex = /(\d{2}:\d{2})\s*[–-]\s*(\d{2}:\d{2})/g;
    let tMatch;
    while ((tMatch = timeRegex.exec(block)) !== null) {
      intervals.push(`${tMatch[1]}-${tMatch[2]}`);
    }
    if (intervals.length > 0) {
      queues[queueKey] = intervals;
    }
  }

  return queues;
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
      },
    });

    if (!res.ok) {
      throw new Error(`HTTP ${res.status} при запросе ${SOURCE_URL}`);
    }

    const html = await res.text();
    const queues = parseQueuesFromHtml(html);
    const queueCount = Object.keys(queues).length;

    if (queueCount === 0) {
      throw new Error('Не удалось найти очереди 1.1–6.2 в ответе (возможно, антибот-страница или изменилась верстка)');
    }

    // Ключ начала текущих суток в UTC (проверьте, какой именно timestamp ожидает ваш PHP-скрипт)
    const now = new Date();
    const dayStartUtcSec = Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) / 1000);

    const payload = {
      source: SOURCE_URL,
      updatedAt: now.toISOString(),
      fact: {
        data: {
          [String(dayStartUtcSec)]: queues,
        },
      },
    };

    const formatted = JSON.stringify(payload, null, 2) + '\n';
    const absOutput = path.resolve(OUTPUT_FILE);
    await fs.mkdir(path.dirname(absOutput), { recursive: true });
    await fs.writeFile(absOutput, formatted, 'utf8');

    console.log(`Сохранено очередей: ${queueCount} в ${OUTPUT_FILE}, ключ дня: ${dayStartUtcSec}`);
  } catch (err) {
    console.error('[ERR]', err.message);
    if (err.cause) {
      console.error('[CAUSE]', err.cause);
    }
    process.exit(1);
  } finally {
    clearTimeout(timer);
  }
}

main();
