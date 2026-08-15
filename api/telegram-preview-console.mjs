import { optionalEnv } from "../runtime/http.mjs";

const html = `<!doctype html>
<html lang="uk">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Telegram Preview · автообробка</title>
  <style>
    :root{font-family:Inter,system-ui,sans-serif;color:#17212b;background:#f7f5ef}
    *{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px}
    main{width:min(620px,100%);background:#fff;border:1px solid #dedbd2;border-radius:24px;padding:28px;box-shadow:0 16px 48px #17212b14}
    .eyebrow{color:#65727d;font-size:12px;font-weight:700;letter-spacing:.12em;text-transform:uppercase}
    h1{font-size:clamp(28px,6vw,42px);line-height:1.05;margin:12px 0}p{color:#5d6872;line-height:1.55}
    .state{display:flex;gap:12px;align-items:center;margin:24px 0;padding:16px;border-radius:16px;background:#e8f5ef}
    .dot{width:12px;height:12px;border-radius:50%;background:#2c956b;box-shadow:0 0 0 6px #2c956b1c}
    .state[data-state="error"]{background:#fff1ef}.state[data-state="error"] .dot{background:#c7564b;box-shadow:0 0 0 6px #c7564b1c}
    .state[data-state="stopped"]{background:#f2f1ed}.state[data-state="stopped"] .dot{background:#8a9299;box-shadow:none}
    strong{display:block}.meta{font-size:13px;color:#65727d;margin-top:3px}
    .actions{display:flex;gap:10px;flex-wrap:wrap}button{min-height:44px;border:1px solid #d7d3ca;border-radius:13px;background:#fff;padding:0 18px;font:inherit;font-weight:700;cursor:pointer}
    button.primary{background:#17212b;color:#fff;border-color:#17212b}button:focus-visible{outline:3px solid #76b8ff;outline-offset:2px}
    code{display:block;margin-top:22px;padding:14px;border-radius:14px;background:#f5f4f0;color:#46515b;white-space:pre-wrap;word-break:break-word;font-size:12px}
  </style>
</head>
<body>
<main>
  <div class="eyebrow">Захищений Preview</div>
  <h1>Telegram автообробка</h1>
  <p>Залиш цю вкладку відкритою під час тесту. Вона автоматично забирає натискання кнопок із Telegram приблизно кожні 2,5 секунди. Через 15 хвилин зупиниться сама.</p>
  <div class="state" id="state" data-state="running"><span class="dot"></span><div><strong id="title">Автообробка працює</strong><span class="meta" id="meta">Перший запит…</span></div></div>
  <div class="actions"><button class="primary" id="start" type="button">Запустити</button><button id="stop" type="button">Зупинити</button><button id="once" type="button">Перевірити зараз</button></div>
  <code id="result">Очікуємо Telegram callback…</code>
</main>
<script>
  const state = document.querySelector('#state');
  const title = document.querySelector('#title');
  const meta = document.querySelector('#meta');
  const result = document.querySelector('#result');
  let timer = null;
  let busy = false;
  let stopAt = 0;

  const show = (kind, heading, detail) => {
    state.dataset.state = kind;
    title.textContent = heading;
    meta.textContent = detail;
  };
  const poll = async () => {
    if (busy) return;
    if (stopAt && Date.now() >= stopAt) return stop('15 хвилин минуло — за потреби запусти ще раз');
    busy = true;
    try {
      const response = await fetch('/api/telegram-setup', {
        method: 'POST',
        headers: {'Content-Type':'application/json'},
        body: JSON.stringify({action:'poll'}),
      });
      const data = await response.json();
      result.textContent = JSON.stringify(data, null, 2);
      if (!response.ok || !data.ok) throw new Error((data.failure_codes || []).join(', ') || data.error || 'poll_failed');
      const activity = Number(data.processed || 0) + Number(data.callbacks || 0) + Number(data.messages || 0);
      show('running', activity ? 'Telegram оновлено' : 'Автообробка працює', 'Остання перевірка: ' + new Date().toLocaleTimeString('uk-UA'));
    } catch (error) {
      show('error', 'Не вдалося обробити', String(error.message || error));
    } finally {
      busy = false;
    }
  };
  const start = () => {
    clearInterval(timer);
    stopAt = Date.now() + 15 * 60 * 1000;
    show('running', 'Автообробка працює', 'Перевіряємо Telegram…');
    poll();
    timer = setInterval(poll, 2500);
  };
  const stop = (message = 'Зупинено вручну') => {
    clearInterval(timer); timer = null; stopAt = 0;
    show('stopped', 'Автообробку зупинено', message);
  };
  document.querySelector('#start').addEventListener('click', start);
  document.querySelector('#stop').addEventListener('click', () => stop());
  document.querySelector('#once').addEventListener('click', poll);
  start();
</script>
</body>
</html>`;

export default function handler(request, response) {
  if (request.method !== "GET") {
    response.setHeader("Allow", "GET");
    return response.status(405).end();
  }
  if (optionalEnv("VERCEL_ENV") !== "preview") return response.status(404).end();
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Content-Type", "text/html; charset=utf-8");
  response.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'");
  response.setHeader("X-Content-Type-Options", "nosniff");
  return response.status(200).send(html);
}
