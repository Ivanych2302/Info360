const fs = require('fs');
const path = require('path');

const OUT_FILE = path.join(__dirname, '..', 'data', 'poltava.json');
// Забираем уже распаршенный и проверенный JSON напрямую
const SOURCE_URL = 'https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/poltava.json';

async function main() {
  const res = await fetch(SOURCE_URL);

  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${SOURCE_URL}`);
  }

  const jsonText = await res.text();
  if (!jsonText || jsonText.length < 50) {
    throw new Error('Empty or invalid JSON response');
  }

  // Проверяем, что это валидный JSON, перед сохранением
  const parsed = JSON.parse(jsonText);

  // Сохраняем полученный файл к себе
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  const tmp = `${OUT_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, OUT_FILE);

  console.log(`[OK] Wrote verified schedule to ${OUT_FILE}`);
}

main().catch((err) => {
  console.error('[ERR]', err.message);
  process.exit(1);
});
