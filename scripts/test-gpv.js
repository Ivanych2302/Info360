
const URL = 'https://www.poe.pl.ua/customs/newgpv-info.php';

async function main() {
  const date = '20-12-2026';

  console.log(`[TEST] Запрашиваем официальный график на ${date}`);
  console.log(`[URL] ${URL}`);

  const response = await fetch(URL, {
    method: 'POST',
    headers: {
      'User-Agent': 'Mozilla/5.0',
      'Accept': 'text/html,application/json,*/*',
      'Content-Type': 'application/x-www-form-urlencoded',
      'Origin': 'https://www.poe.pl.ua',
      'Referer': 'https://www.poe.pl.ua/',
    },
    body: new URLSearchParams({
      date_in: date,
    }),
    signal: AbortSignal.timeout(30000),
  });

  console.log(`[HTTP] ${response.status}`);
  console.log(`[Content-Type] ${response.headers.get('content-type')}`);

  const html = await response.text();

  console.log(`[SIZE] ${html.length} bytes`);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  console.log(`[TABLE] ${html.includes('turnoff-scheduleui-table')}`);
  console.log(`[light_1] ${(html.match(/light_1/g) || []).length}`);
  console.log(`[light_2] ${(html.match(/light_2/g) || []).length}`);
  console.log(`[light_3] ${(html.match(/light_3/g) || []).length}`);

  console.log('\n===== RESPONSE START =====\n');
  console.log(html.substring(0, 10000));
  console.log('\n===== RESPONSE END =====\n');
}

main().catch((err) => {
  console.error('[ERROR]', err);
  console.error('[CAUSE]', err.cause);
  process.exit(1);
});

