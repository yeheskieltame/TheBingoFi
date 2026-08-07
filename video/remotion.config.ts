import { Config } from "@remotion/cli/config";

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);

/*
 * Film ini banyak memakai transform ber-skala besar (kamera) di atas gambar
 * beresolusi tinggi. Chrome default kadang me-rasterize ulang tiap frame dan
 * bikin render lambat; scale 1 + jpeg sudah cukup untuk output 1080p.
 */
Config.setScale(1);
Config.setCodec("h264");
/*
 * CRF 20, bukan 18. Isi film ini grafis datar dan teks tajam, bukan rekaman
 * kamera: pada 18 file jadi ~85 MB tanpa satu pun perbedaan yang kelihatan.
 * Ukuran itu bikin video susah dikirim ke orang, dan video pitch yang tidak
 * terkirim tidak ada gunanya.
 */
Config.setCrf(20);
