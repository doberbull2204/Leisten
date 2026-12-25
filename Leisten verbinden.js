// Variables used by Scriptable.
// icon-color: teal; icon-glyph: link;
//
// LEISTEN VERBINDEN – holt einmalig die Mesh-Zugangsdaten deiner eigenen
// Leisten aus deinem Hao-Deng-Konto und legt sie im Schlüsselbund ab.
// E-Mail und Passwort werden NICHT gespeichert. Es wird nichts an den Leisten geändert.
//
// Protokoll nach UniLED (MIT, Copyright (c) 2022 Phil M) und der Arbeit von SleepyNinja0o.

const STORE = "mein-licht-mesh";
const SERVERS = {
  EU: "http://eumeshcloud.magichue.net:8081/MeshClouds/",
  US: "http://usmeshcloud.magichue.net:8081/MeshClouds/"
};
const APPKEY = "0FC154F9C01DFA9656524A0EFABC994F"; // öffentlicher App-Schlüssel, kein persönlicher

// ---------- Kryptografie ----------
function utf8(s) { return Array.from(unescape(encodeURIComponent(s))).map(c => c.charCodeAt(0)); }
function hex(b) { return b.map(x => ("0" + x.toString(16)).slice(-2)).join(""); }

function md5(str) {
  const b = utf8(str), len = b.length;
  b.push(0x80);
  while (b.length % 64 !== 56) b.push(0);
  for (let i = 0; i < 8; i++) b.push(Math.floor(len * 8 / Math.pow(2, 8 * i)) & 255);
  const S = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
  let h = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476].map(x => x | 0);
  for (let o = 0; o < b.length; o += 64) {
    const w = [];
    for (let i = 0; i < 16; i++) w.push(b[o + i * 4] | b[o + i * 4 + 1] << 8 | b[o + i * 4 + 2] << 16 | b[o + i * 4 + 3] << 24);
    let [A, B, C, D] = h;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4;
      const f = r === 0 ? (B & C) | (~B & D) : r === 1 ? (D & B) | (~D & C) : r === 2 ? B ^ C ^ D : C ^ (B | ~D);
      const g = r === 0 ? i : r === 1 ? (5 * i + 1) % 16 : r === 2 ? (3 * i + 5) % 16 : (7 * i) % 16;
      const k = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) | 0;
      const t = (A + f + k + w[g]) | 0, s = S[r][i % 4];
      A = D; D = C; C = B;
      B = (B + (t << s | t >>> (32 - s))) | 0;
    }
    h = [h[0] + A | 0, h[1] + B | 0, h[2] + C | 0, h[3] + D | 0];
  }
  return hex([].concat(...h.map(x => [x & 255, x >>> 8 & 255, x >>> 16 & 255, x >>> 24 & 255])));
}

const SBOX = (() => {
  const s = [0x63];
  let p = 1, q = 1;
  do {
    p = (p ^ (p << 1) ^ (p & 0x80 ? 0x11b : 0)) & 255;
    q ^= q << 1; q ^= q << 2; q ^= q << 4; q &= 255;
    if (q & 0x80) q ^= 0x09;
    const r = n => (q << n | q >> (8 - n)) & 255;
    s[p] = q ^ r(1) ^ r(2) ^ r(3) ^ r(4) ^ 0x63;
  } while (p !== 1);
  return s;
})();
const x2 = a => ((a << 1) ^ (a & 0x80 ? 0x1b : 0)) & 255;

function aesBlock(key, block) {
  const nk = key.length / 4, nr = nk + 6, w = [];
  for (let i = 0; i < nk; i++) w.push(key.slice(4 * i, 4 * i + 4));
  let rc = 1;
  for (let i = nk; i < 4 * (nr + 1); i++) {
    let t = w[i - 1].slice();
    if (i % nk === 0) { t = [SBOX[t[1]] ^ rc, SBOX[t[2]], SBOX[t[3]], SBOX[t[0]]]; rc = x2(rc); }
    else if (nk > 6 && i % nk === 4) t = t.map(v => SBOX[v]);
    w.push(w[i - nk].map((v, j) => v ^ t[j]));
  }
  const rk = r => [].concat(...w.slice(4 * r, 4 * r + 4));
  let s = block.map((v, i) => v ^ rk(0)[i]);
  for (let r = 1; r <= nr; r++) {
    s = s.map((_, i) => SBOX[s[(i + 4 * (i % 4)) % 16]]);
    if (r < nr) {
      const o = [];
      for (let c = 0; c < 16; c += 4) {
        const a = s.slice(c, c + 4), t = a[0] ^ a[1] ^ a[2] ^ a[3];
        for (let j = 0; j < 4; j++) o.push(a[j] ^ t ^ x2(a[j] ^ a[(j + 1) % 4]));
      }
      s = o;
    }
    const k = rk(r);
    s = s.map((v, i) => v ^ k[i]);
  }
  return s;
}
function checkcode(ts) {
  const d = utf8("ZG" + ts), pad = 16 - d.length % 16;
  for (let i = 0; i < pad; i++) d.push(pad);
  let out = [];
  for (let i = 0; i < d.length; i += 16) out = out.concat(aesBlock(utf8(APPKEY), d.slice(i, i + 16)));
  return hex(out);
}

// ---------- Hao-Deng-Server ----------
async function req(method, url, token, body) {
  const r = new Request(url);
  r.method = method;
  r.timeoutInterval = 15;
  r.headers = {
    "User-Agent": "HaoDeng/1.5.7(ANDROID,10,en-US)", "Accept-Language": "en-US",
    "Accept": "application/json", "Content-Type": "application/json", "token": token || ""
  };
  if (body) r.body = JSON.stringify(body);
  let t;
  try { t = await r.loadString(); }
  catch (e) { throw new Error("Server nicht erreichbar: " + (e.message || e)); }
  let j;
  try { j = JSON.parse(t); } catch (e) { throw new Error("Unerwartete Antwort (Status " + r.response.statusCode + ")."); }
  if (!j.ok) throw new Error(j.err_msg || j.error || "Status " + r.response.statusCode);
  return j.result;
}

async function fetchMesh(user, pass) {
  let me, base;
  const errs = [];
  for (const n of ["EU", "US"]) {
    const ts = String(Date.now());
    try {
      me = await req("POST", SERVERS[n] + "apixp/User001/LoginForUser/ZG", "", {
        userID: user, password: md5(pass), appSys: "Android", timestamp: ts, appVer: "", checkcode: checkcode(ts)
      });
      base = SERVERS[n];
      break;
    } catch (e) { errs.push(n + ": " + e.message); }
  }
  if (!me) throw new Error("Anmeldung fehlgeschlagen.\n" + errs.join("\n"));
  const uid = encodeURIComponent(me.userId), tok = me.auth_token;
  const places = await req("POST", base + "apixp/MeshData/GetMyMeshPlaceItems/ZG?userId=" + uid, tok);
  const out = [];
  for (const p of places || []) {
    const ds = await req("GET", base + "apixp/MeshData/GetMyMeshDeviceItems/ZG?placeUniID=" +
      encodeURIComponent(p.placeUniID) + "&userId=" + uid, tok);
    out.push({
      name: p.displayName, key: p.meshKey, pass: p.meshPassword,
      devices: (ds || []).map(d => ({
        name: d.displayName, mac: d.macAddress, addr: d.meshAddress,
        uuid: d.meshUUID, type: d.deviceType, wiring: d.wiringType
      }))
    });
  }
  return out;
}

// ---------- Ablauf ----------
async function say(title, text) {
  const a = new Alert();
  a.title = title; a.message = text; a.addAction("OK");
  await a.presentAlert();
}
async function copyCode() {
  Pasteboard.copyString(Data.fromString(Keychain.get(STORE)).toBase64String());
  await say("Code kopiert", "Füge ihn jetzt auf der Seite „Meine Leisten“ in Bluefy ein. Gib ihn nicht weiter: Er enthält das Passwort deiner Leisten.");
}
async function main() {
  if (Keychain.contains(STORE)) {
    const b = new Alert();
    b.title = "Meine Leisten";
    b.message = "Deine Zugangsdaten sind schon gespeichert.";
    b.addAction("Code für Bluefy kopieren");
    b.addAction("Neu anmelden");
    b.addCancelAction("Abbrechen");
    const c = await b.presentAlert();
    if (c === -1) return;
    if (c === 0) return copyCode();
  }
  const a = new Alert();
  a.title = "Hao-Deng-Konto";
  a.message = "Dieselben Daten wie in der Hao-Deng-App. Sie gehen nur an den Hao-Deng-Server und werden nicht gespeichert. Der Server nutzt keine sichere Verbindung, mach das also nur im eigenen WLAN.";
  a.addTextField("E-Mail", "");
  a.addSecureTextField("Passwort", "");
  a.addAction("Verbinden");
  a.addCancelAction("Abbrechen");
  if ((await a.presentAlert()) === -1) return;
  const user = a.textFieldValue(0).trim(), pass = a.textFieldValue(1);
  if (!user || !pass) return say("Es fehlt etwas", "Bitte E-Mail und Passwort eingeben.");
  let m;
  try { m = await fetchMesh(user, pass); }
  catch (e) { return say("Das hat nicht geklappt", e.message); }
  const n = m.reduce((s, p) => s + p.devices.length, 0);
  if (!n) return say("Keine Leisten gefunden", "Die Anmeldung hat geklappt, aber in diesem Konto sind keine Leisten gespeichert.");
  Keychain.set(STORE, JSON.stringify(m));
  // Zeigt bewusst keine Passwörter an, damit ein Screenshot unbedenklich ist
  await say("Geschafft: " + n + (n === 1 ? " Leiste" : " Leisten"), m.map(p =>
    p.name + " (" + (p.key || "ohne Namen") + ", Passwort " + (p.pass ? "vorhanden" : "FEHLT") + ")\n" +
    p.devices.map(d => "• " + d.name + ", Nr. " + d.addr + ", Typ " + d.type + "/" + d.wiring +
      ", MAC " + (d.mac ? "vorhanden" : "FEHLT")).join("\n")).join("\n\n"));
  await copyCode();
}
await main();
Script.complete();
