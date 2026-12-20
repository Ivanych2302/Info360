const fs = require('fs');
const path = require('path');

const OUT_FILE = path.join(__dirname, '..', 'data', 'poltava.json');
const SOURCE_URL = 'https://www.poe.pl.ua/customs/dynamic-unloading-info.php';

function buildEmptyDaySlots() {
  const slots = [];
  for (let i = 0; i < 48; i++) {
    const startMin = i * 30;
    const endMin = startMin + 30;
    const sh = String(Math.floor(startMin / 60)).padStart(2, '0');
    const sm = String(startMin % 60).padStart(2, '0');
    const eh = String(Math.floor(endMin / 60)).padStart(2, '0');
    const em = String(endMin % 60).padStart(2, '0');
    slots.push({
      slot: i,
      label: `${sh}:${sm}-${eh}:${em}`,
      outage: false,
      events: [],
    });
  }
  return slots;
}

function intervalOverlapsSlot(beginMin, endMin, slotStartMin, slotEndMin) {
  // Учитываем конец суток 23:59 как полный захват последнего слота 23:30-24:00 (1440 мин)
  const effectiveEnd = endMin === 23 * 60 + 59 ? 24 * 60 : endMin;
  return beginMin < slotEndMin && effectiveEnd > slotStartMin;
}

function transformSchedule(records) {
  const byDate = {};

  for (const item of records) {
    const dateKey = item.unloaddata || 'unknown';
    if (!byDate[dateKey]) {
      byDate[dateKey] = buildEmptyDaySlots();
    }

    const beginMin = Number(item.beginhour || 0) * 60 + Number(item.beginminute || 0);
    const endMin = Number(item.endhour || 0) * 60 + Number(item.endminute || 0);

    const eventInfo = {
      queue: item.unloading_queue_number ?? null,
      type: item.unloadingtypename || null,
      reason: item.unloadingreasonname || null,
      volume: item.volume ?? null,
      note: item.note || null,
      createdAt: item.createddate || null,
    };

    const daySlots = byDate[dateKey];
    for (let i = 0; i < 48; i++) {
      const slotStart = i * 30;
      const slotEnd = slotStart + 30;
      if (intervalOverlapsSlot(beginMin, endMin, slotStart, slotEnd)) {
        daySlots[i].outage = true;
        daySlots[i].events.push(eventInfo);
      }
    }
  }

  return {
    source: SOURCE_URL,
    updatedAt: new Date().toISOString(),
    days: byDate,
  };
}

async function main() {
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

  const output = transformSchedule(records);

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = `${OUT_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(output, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, OUT_FILE);

  console.log(`[OK] Wrote ${Object.keys(output.days).length} day(s) to ${OUT_FILE}`);
}

main().catch((err) => {
  console.error('[ERR]', err.message);
  process.exit(1);
});
