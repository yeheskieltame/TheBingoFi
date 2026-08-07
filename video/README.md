# video/ — Film perkenalan TheBingoFi

Video perkenalan 63 detik (1920x1080, 30fps) yang dibangun dengan
[Remotion](https://remotion.dev): React yang dirender jadi frame, jadi seluruh
filmnya adalah kode, bukan file proyek editor yang cuma bisa dibuka satu orang.

Sengaja BERDIRI SENDIRI, di luar pnpm workspace (`pnpm-workspace.yaml` hanya
memuat `server` dan `web`). Alasannya praktis: Railway menjalankan
`pnpm install --frozen-lockfile` dan akan gagal kalau lockfile menyebut paket
yang tidak ikut ter-upload. Folder ini punya `node_modules/` dan
`package-lock.json` sendiri, dan sudah dikecualikan lewat `.railwayignore`.

## Jalankan

```bash
cd video
npm install

npm run dev        # buka Remotion Studio (preview + scrub timeline)
npm run render     # -> out/thebingofi-intro.mp4  (~2 menit, ~65 MB)
npm run still -- --frame=518   # satu frame saja, untuk cek cepat
npm run typecheck
```

Hasil render pakai CRF 20: aman untuk diputar di layar besar saat pitch dan
untuk diunggah ke YouTube/Drive. Kalau butuh salinan yang cukup kecil untuk
dikirim lewat chat, kompres terpisah, jangan turunkan kualitas master:

```bash
ffmpeg -i out/thebingofi-intro.mp4 -crf 27 -preset slow out/share.mp4
```

> **Node 22 atau 24, jangan Node 25+.** Bundler Remotion memuat `typescript`
> lewat CommonJS, dan TypeScript 7 sudah tidak mengekspor `typescript.sys` di
> jalur itu, sehingga bundling gagal sebelum satu frame pun dirender. Karena
> itu `typescript` di sini di-pin ke `^5`. Kalau ada yang menaikkannya ke 7,
> render akan mati dengan `Cannot read properties of undefined (reading 'readFile')`.

## Aset

Tidak ada aset gambar yang disimpan di folder ini. `npm run assets` (jalan
otomatis sebelum `dev` dan `render`) menyalinnya dari sumber aslinya:

| Sumber | Tujuan | Isi |
| --- | --- | --- |
| `web/public/assets/skills/` | `public/skills/` | artwork NFT 5 skill |
| `web/public/images/background/bg.webp` | `public/bg.webp` | art latar aplikasi |
| `docs/images/` | `public/shots/` | screenshot produk |
| `assets/logo.png` | `public/logo.png` | logo |

Jadi kalau artwork atau screenshot diperbarui, film ikut terbarui tanpa perlu
menyunting apa pun di `src/`. `public/` dan `out/` ada di `.gitignore`.

Alamat kontrak TIDAK ditulis ulang di sini: `scenes/ChainScene.tsx` meng-import
`contracts/deployments/91342.json` langsung, file yang sama yang dibaca server
dan frontend. Redeploy kontrak, alamat di video ikut benar sendiri.

Warna dan font di `src/theme.ts` menyalin `web/src/app/globals.css` dan
`web/src/app/layout.tsx`. Kalau tema web berubah, ubah di sini juga.

## Cara filmnya disusun

Bukan potongan-potongan yang disambung. Semua bab (selain hook dan penutup)
hidup berdampingan di SATU kanvas 8400x4200, dan yang berpindah adalah kamera.

```
                        [ Title ]
                            |
   [ Turn ] ---------- [ Skills ] ---------- [ Chain ]
                            |
                        [ Social ]
```

- `timeline.ts` — satu-satunya sumber waktu dan koordinat. Jendela frame tiap
  bab dan titik pusat tiap stasiun ada di sini.
- `camera/path.ts` — jalur kamera, dibangun DARI angka di `timeline.ts`. Kalau
  satu bab diperpanjang, kamera ikut bergeser sendiri.
- `camera/Camera.tsx` — menggeser dan menskalakan dunia. Skalanya diinterpolasi
  di ruang logaritmik; kalau linier, zoom terasa melesat di awal lalu
  tersangkut di akhir.
- `Intro.tsx` — merakit semuanya. Tiap stasiun dipasang dari frame mulainya
  sampai film habis (bukan sampai babnya selesai), supaya shot mundur di detik
  ke-53 memperlihatkan seluruh peta, bukan panggung kosong.

Konsekuensi yang perlu diingat saat menyunting: **tata letak stasiun dan jalur
kamera saling terikat.** Melebarkan konten sebuah stasiun bisa membuatnya
terpotong tepi frame di titik kamera berhenti. Kalau mengubah salah satu, render
satu frame di titik henti terkait dan lihat hasilnya.

## Kalau mau menambah musik

Belum ada trek audio: repo ini tidak memuat musik berlisensi. Untuk
menambahkannya, taruh file di `public/`, lalu di `Intro.tsx`:

```tsx
import { Audio, staticFile } from "remotion";
<Audio src={staticFile("music.mp3")} volume={0.35} />
```

Pastikan lisensinya mengizinkan pemakaian komersial sebelum video dipakai untuk
pitch.
