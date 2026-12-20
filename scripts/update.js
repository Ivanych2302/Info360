const fs = require('fs');
const path = require('path');

const OUT_FILE = path.join(__dirname, '..', 'data', 'poltava.json');
const SOURCE_URL = 'https://www.poe.pl.ua/customs/new/grafik-vidklyuchen.php';

function decodeHtml(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(html = '') {
  return decodeHtml(String(html).replace(/<[^>]*>/g, ' '));
}

function extractQueuesFromHtml(html) {
  const queues = {};
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let rowMatch;

  while ((rowMatch = rowRegex.exec(html)) !== null) {
    const rowHtml = rowMatch[1];
    const cells = [];
    const cellRegex = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
    let cellMatch;

    while ((cellMatch = cellRegex.exec(rowHtml)) !== null) {
      cells.push({
        raw: cellMatch[1],
        text: stripTags(cellMatch[1]),
      });
    }

    if (cells.length < 2) continue;

    // Ищем обозначение очереди вида 1.1, 1.2 ... 6.2
    const queueMatch = cells[0].text.match(/\b([1-6]\.[1-2])\b/);
    if (!queueMatch) continue;

    const queueId = queueMatch[1];
    const slotCells = cells.slice(1);

    // Если в строке 48 ячеек (по 30 минут на ячейку) — нормализуем в 24 часа
    if (slotCells.length >= 48) {
      const hours = [];
      for (let h = 0; h < 24; h++) {
        const firstHalf = slotCells[h * 2]?.raw || '';
        const secondHalf = slotCells[h * 2 + 1]?.raw || '';
        const combined = `${firstHalf} ${secondHalf}`.toLowerCase();

        const isOff =
          combined.includes('mfirst') ||
          combined.includes('msecond') ||
          combined.includes('off') ||
          combined.includes('bg-') ||
          /style\s*=\s*["'][^"']*background/i.test(combined);

        hours.push(isOff ? 1 : 0);
      }
      queues[queueId] = hours;
    } else {
      // Фоллбэк: сохраняем текстовое описание интервалов, если таблица в другом виде
      queues[queueId] = slotCells.map((c) => c.text).filter(Boolean);
    }
  }

  return queues;
}

async function main() {
  const res = await fetch(SOURCE_URL, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'uk-UA,uk;q=0.9,ru;q=0.8,en;q=0.7',
    },
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${SOURCE_URL}`);
  }

  const html = await res.text();
  if (!html || html.length < 200) {
    throw new Error('Empty or unexpectedly short HTML response');
  }

  const queues = extractQueuesFromHtml(html);
  const queueCount = Object.keys(queues).length;

  if (queueCount === 0) {
    throw new Error('Parsed 0 queues — source layout or anti-bot challenge may have changed');
  }

  const payload = {
    source: SOURCE_URL,
    updatedAt: new Date().toISOString(),
    queuesCount: queueCount,
    queues,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = `${OUT_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, OUT_FILE);

  console.log(`[OK] Updated ${OUT_FILE} with ${queueCount} queues`);
}

main().catch((err) => {
  console.error('[ERR]', err.message);
  process.exit(1);
});
