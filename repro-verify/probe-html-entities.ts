import { escapeHtml } from "../src/templates.ts";
const payloads = [
  '" onmouseover="alert(1)',
  "' onerror='alert(1)",
  '<script>alert(1)</script>',
  '&lt;script&gt;alert(1)&lt;/script&gt;',
  '&#60;img src=x onerror=alert(1)&#62;',
  'x" autofocus onfocus="alert(1)',
  'normal', '', 'abc',
];
for (const p of payloads) console.log("IN ", JSON.stringify(p), "\nOUT", escapeHtml(p));
for (let i = 0; i < 1000; i++) {
  const s = Math.random().toString(36).slice(2) + "<>&\"'" + String.fromCharCode(32 + Math.floor(Math.random() * 90));
  const out = escapeHtml(s);
  if (/[<>"']/.test(out)) { console.log("UNESCAPED", JSON.stringify(s), JSON.stringify(out)); break; }
}
