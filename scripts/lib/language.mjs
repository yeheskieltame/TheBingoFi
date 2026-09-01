/**
 * Pure text scanner behind scripts/check-language.mjs (spec §14).
 * Whole-word, case-insensitive matches against a stop-list of high-frequency
 * Indonesian function words PLUS common content words (nouns/verbs/adjectives
 * that show up in UI and code comments); an allowlist suppresses genuine false
 * positives. Every entry is a word with no English homograph, so a match is
 * always Indonesian text rather than an English word that merely looks alike.
 * That rule keeps two of the most frequent Indonesian words permanently OUT of
 * the list: `di` (English: dependency injection) and `dan` (a given name).
 */

export const DEFAULT_STOP_WORDS = Object.freeze(
  [
    "yang",
    "untuk",
    "dengan",
    "tidak",
    "supaya",
    "karena",
    "sudah",
    "belum",
    "hanya",
    "kalau",
    "jadi",
    "bisa",
    "saat",
    "lewat",
    "tiap",
    "semua",
    "adalah",
    "akan",
    "harus",
    "wajib",
    "bukan",
    "sendiri",
    "pemain",
    "papan",
    "angka",
    "giliran",
    "dipakai",
    "tanpa",
    "dalam",
    "sehingga",
    "agar",
    "tetap",
    "jangan",
    "lihat",
    "pakai",
    "tambah",
    "ubah",
    "hapus",
    "dari",
    "pada",
    "ini",
    "itu",
    "juga",
    "atau",
    "oleh",
    "sebelum",
    "setelah",
    "ketika",
    "masih",
    "lalu",
    "kemudian",
    "kalian",
    "kita",
    "kami",
    "mereka",
    "sekarang",
    "nanti",
    "dulu",
    "cuma",
    "biar",
    "gimana",
    "kenapa",
    "bagaimana",
    "misal",
    "contoh",
    "catatan",
    "aturan",
    "menang",
    "kalah",
    "peluang",
    "bikin",
    "buat",
    "sudah",
    "belum",
    "pemain",
    "identitas",
    "ruang",
    "pamer",
    "petak",
    "memakai",
    "makin",
    "alur",
    "pembelian",
    "tampil",
    "pilih",
    "ambil",
    "kirim",
    "terima",
    "tunggu",
    "mulai",
    "selesai",
    "gagal",
    "berhasil",
    "halaman",
    "tombol",
    "gambar",
    "warna",
    "ukuran",
    "teks",
    "kosong",
    "baru",
    "lama",
    "cepat",
    "lambat",
    "benar",
    "salah",
    "boleh",
    "perlu",
    "pernah",
    "sering",
    "jarang",
    "hampir",
    "sekali",
    "kembali",
    "lagi",
    "masuk",
    "keluar",
    "atas",
    "bawah",
    "kiri",
    "kanan",
    "tengah",
    "tepat",
    "ketat",
    "longgar",
    "terpisah",
    "sama",
    "beda",
    "hidup",
    "mati",
    "penuh",
    "sisa",
    "jumlah",
    "nilai",
    "hasil",
    "daftar",
    "pesan",
    "kartu",
    "nomor",
    "tabel",
    "kolom",
    "baris",
    "sisi",
    "sudut",
    "garis",
    "titik",
    "bentuk",
    "gaya",
    "bayangan",
    "tampilan",
    "latar",
    "tulis",
    "baca",
    "hitung",
    "ganti",
    "simpan",
    "muat",
    "tampilkan",
    "sembunyikan",
    "akun",
    "stabil",
    "kalahkan",
    "satu",
    "dua",
    "tiga",
    "empat",
    "lima",
    "seperti",
    "jika",
    "bila",
    "maka",
    "saja",
    "sebuah",
    "dapat",
    "sampai",
    "hingga",
    "tapi",
    "namun",
    "bahwa",
    "antara",
    "ke",
    "bagikan",
    "lampirkan",
    "tautan",
    "kontrak",
    "judul",
    "lokal",
    "dompet",
    "skrip",
    "artefak",
    "salinan",
    "keduanya",
    "dibuat",
    "ulang",
    "integrasi",
    "sejajar",
    "katalog",
    "etalase",
  ].filter((w, i, a) => a.indexOf(w) === i),
);

export const TEXT_EXTENSIONS = Object.freeze([
  ".ts",
  ".tsx",
  ".js",
  ".mjs",
  ".cjs",
  ".sol",
  ".md",
  ".mdx",
  ".css",
  ".json",
  ".yml",
  ".yaml",
  ".sh",
  ".toml",
  ".sql",
  ".txt",
]);

/** Path prefixes never scanned (generated, vendored, binary-heavy). */
export const EXCLUDED_PREFIXES = Object.freeze([
  "node_modules/",
  "pnpm-lock.yaml",
  "video/public/",
  "video/package-lock.json",
  "contracts/lib/",
  "contracts/out/",
  ".superpowers/",
  "apps/web/public/",
  "packages/ui/assets/",
]);

/** @typedef {{ path: string; word?: string; pattern?: RegExp }} AllowRule */

export function parseAllowlist(text) {
  const rules = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf(":");
    if (idx === -1) {
      rules.push({ path: line });
      continue;
    }
    const path = line.slice(0, idx);
    const rest = line.slice(idx + 1);
    // `path:` with nothing after it would build a rule whose word is the empty
    // string — it can never match a flagged word, so it silently allows
    // nothing while reading like a real exemption. Reject it at parse time.
    if (rest === "")
      throw new Error(
        `check-language.allow: rule "${line}" has an empty word/pattern. ` +
          `Use "${path}" to allow the whole file, "${path}:<word>", or "${path}:/<line regex>/".`,
      );
    if (rest.startsWith("/") && rest.endsWith("/") && rest.length > 1)
      rules.push({ path, pattern: new RegExp(rest.slice(1, -1)) });
    else rules.push({ path, word: rest.toLowerCase() });
  }
  return rules;
}

/**
 * A rule matches when its path equals the file AND it is either a whole-file
 * rule (no word, no pattern), a word rule matching the flagged word, or a
 * regex rule matching the line text. Written with explicit branches (rather
 * than a single `a && b || c || d` expression) so each rule kind is
 * unambiguous regardless of && / || precedence.
 */
function allowed(rules, file, word, lineText) {
  return rules.some((r) => {
    if (r.path !== file) return false;
    if (r.word === undefined && r.pattern === undefined) return true;
    if (r.word !== undefined && r.word === word) return true;
    if (r.pattern !== undefined && r.pattern.test(lineText)) return true;
    return false;
  });
}

export function scanText(text, { stopWords = DEFAULT_STOP_WORDS, allow = [], file = "" } = {}) {
  // Stop words are all plain ASCII letters (no regex metacharacters), so no
  // escaping is needed before interpolating them into the alternation.
  const pattern = new RegExp(`\\b(${stopWords.join("|")})\\b`, "gi");
  const hits = [];
  text.split("\n").forEach((lineText, i) => {
    for (const m of lineText.matchAll(pattern)) {
      const word = m[1].toLowerCase();
      if (!allowed(allow, file, word, lineText)) hits.push({ line: i + 1, word, text: lineText });
    }
  });
  return hits;
}
