// Run: node functions/tests/client-info.test.mjs
import { clientInfo } from "../_lib/client-info.js";
let bad = 0; const ok = (c, m) => { console.log((c ? "PASS  " : "FAIL  ") + m); if (!c) bad++; };
const t = (ua, os, browser) => { const r = clientInfo(ua); ok(r.os === os && r.browser === browser, `${os} / ${browser}: ${JSON.stringify(r)}`); };
t("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Windows", "Chrome 131");
t("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.2849.5", "Windows", "Edge 130");
t("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 OPR/114.0.0.0", "macOS", "Opera 114");
t("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "Linux", "Chrome 131");
t("Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", "ChromeOS", "Chrome 131");
t("", "Other", "Other"); t(null, "Other", "Other");
ok(clientInfo("x".repeat(5000)).os === "Other", "a huge string is handled");
process.exit(bad ? 1 : 0);
