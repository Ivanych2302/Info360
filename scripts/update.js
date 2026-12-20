const fs = require('fs');
const path = require('path');

const OUT_FILE = path.join(__dirname, '..', 'data', 'poltava.json');

async function main() {
  const now = new Date().toISOString();

  // Поки що тестовий каркас: на наступному етапі підключимо реальний запит до джерела
  const payload = {
    source: 'info360-poltava-gpv',
    updatedAt: now,
    status: 'init',
    queues: {}
  };

  if (!payload.updatedAt) {
    throw new Error('Missing timestamp, aborting write');
  }

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = `${OUT_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, OUT_FILE);

  console.log(`[OK] Wrote ${OUT_FILE} at ${now}`);
}

main().catch((err) => {
  console.error('[ERR]', err.message);
  process.exit(1);
});

