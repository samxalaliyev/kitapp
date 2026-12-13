/**
 * Supabase Edge Function: Smart Share & Deep-Link Redirect (`share-redirect`)
 *
 * When a viewer taps an Instagram Story or shared Litera link:
 * - Attempts to open the Litera app directly (`litera://book/<bookId>` or `litera://`)
 * - Automatically falls back within 600ms to Google Play Store (Android) or App Store (iOS)
 *
 * Deploy:
 *   supabase functions deploy share-redirect --no-verify-jwt
 */

declare const Deno: {
  env: { get(key: string): string | undefined };
  serve: (handler: (req: Request) => Promise<Response>) => void;
};

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.literabooks.app';

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const rawBookId = (url.searchParams.get('bookId') || '').replace(/[^a-zA-Z0-9_\-]/g, '');
  const ua = (req.headers.get('user-agent') || '').toLowerCase();
  const appStoreUrl = Deno.env.get('LITERA_APP_STORE_URL') || PLAY_STORE_URL;

  const isIOS = /iphone|ipad|ipod/.test(ua);
  const isAndroid = /android/.test(ua);
  const storeUrl = isIOS ? appStoreUrl : PLAY_STORE_URL;
  const deepLink = rawBookId ? `litera://book/${rawBookId}` : 'litera://';

  // On Android Chrome/Instagram in-app browser, intent:// opens app if installed or Play Store automatically
  const androidIntentUrl = rawBookId
    ? `intent://book/${rawBookId}#Intent;scheme=litera;package=com.literabooks.app;S.browser_fallback_url=${encodeURIComponent(PLAY_STORE_URL)};end`
    : `intent://#Intent;scheme=litera;package=com.literabooks.app;S.browser_fallback_url=${encodeURIComponent(PLAY_STORE_URL)};end`;

  const targetLaunch = isAndroid ? androidIntentUrl : deepLink;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Litera — Read & Learn English</title>
  <meta property="og:title" content="Litera — Read Classic Books & Learn English" />
  <meta property="og:description" content="Tap to open in Litera or download free on Google Play & App Store." />
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0d0f17;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;text-align:center;padding:24px}
    .card{max-width:360px;background:#161a29;border:1px solid rgba(212,175,122,0.35);border-radius:24px;padding:32px 24px}
    h1{color:#d4af7a;margin:0 0 8px;font-size:26px}
    p{color:#94a3b8;font-size:14px;line-height:1.5;margin:0 0 24px}
    .btn{display:block;background:#d4af7a;color:#0d0f17;text-decoration:none;font-weight:700;padding:14px 20px;border-radius:999px;margin-bottom:12px}
    .sub{display:block;color:#d4af7a;text-decoration:none;font-size:13px;font-weight:600;padding:8px}
  </style>
</head>
<body>
  <div class="card">
    <h1>Litera</h1>
    <p>Opening Litera... If the app does not open automatically, tap below to download.</p>
    <a class="btn" href="${storeUrl}">Download Litera</a>
    <a class="sub" href="${deepLink}">Open in App</a>
  </div>
  <script>
    (function() {
      var start = Date.now();
      window.location.href = ${JSON.stringify(targetLaunch)};
      setTimeout(function() {
        if (Date.now() - start < 1800) {
          window.location.href = ${JSON.stringify(storeUrl)};
        }
      }, 750);
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: 200,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' },
  });
});

