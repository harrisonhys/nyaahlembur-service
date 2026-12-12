# Nyaah Lembur Business API

Backend bisnis untuk aplikasi pemesanan paket wisata Desa Purwabakti. Spesifikasi: `Spesifikasi-Teknis-Backend-Nyaah-Lembur.md`. Kontrak HTTP: `openapi.yaml`. Swagger UI di `http://localhost:3001/docs` (JSON di `/openapi.json`; nonaktif di production kecuali `DOCS_ENABLED=true`). REST client siap pakai: `http/nyaahlembur.http` (ekstensi REST Client VS Code atau JetBrains HTTP Client).

Bun 1.1.42 + Express + TypeScript + `bun:sqlite`. Autentikasi dimiliki Auth Service terpisah; API ini memvalidasi Bearer token lewat `GET {AUTH_BASE_URL}/api/v1/auth/me` pada setiap request terlindungi.

## Development

```sh
bun install --frozen-lockfile
cp .env.example .env        # isi AUTH_BASE_URL dan AUTH_ISSUER_ID
bun run migrate
bun run seed:demo           # kategori + paket demo (ditandai [DEMO])
bun run dev                 # http://localhost:3001/api/v1
bun test && bun run typecheck
```

## Halaman laporan admin

Buka `/` pada server, misalnya `https://nyaahlembur.nxt.my.id`. Masuk menggunakan Google; laporan hanya tersedia untuk akun yang telah diberi role admin dengan `provision-admin --auth-user-id <uuid>`. Filter laporan menggunakan tanggal kunjungan. Nilai pesanan berhasil adalah jumlah total pesanan berstatus `berhasil` atau `selesai`, bukan laporan penerimaan kas.

Konfigurasikan `https://nyaahlembur.nxt.my.id` sebagai Authorized JavaScript origin pada OAuth Web client ID yang digunakan halaman (tambahkan origin localhost untuk development). Auth Service pada `AUTH_BASE_URL` juga harus menerima client ID `719232078562-6dj99gu23rhhogvln3hfqibq23emevb0.apps.googleusercontent.com` dalam konfigurasi `GOOGLE_WEB_CLIENT_ID`. Halaman menyimpan access token hanya di memori; setelah kedaluwarsa atau halaman dimuat ulang, admin perlu masuk lagi.

## Subcommand operasional

| Perintah | Fungsi |
| --- | --- |
| `serve` | HTTP + scheduler (expire tiap menit, harian: selesai otomatis, cleanup, rekonsiliasi berkas, backup 7 hari) |
| `migrate` | Migrasi versioned dengan checksum |
| `seed [--demo]` | Kategori; `--demo` menambah paket contoh (produksi perlu `--force`) |
| `provision-admin --auth-user-id <uuid> [--revoke]` | Menjadikan akun auth sebagai admin (dicatat di audit). Role hanya dari database |
| `backup [--output-dir d]` | `VACUUM INTO` + salin berkas + manifest hash + verifikasi |
| `healthcheck` | Probe `/health/ready` lokal, exit 0 bila sehat |

Dari source: `bun src/main.ts <perintah>`. Dari binary/container: `nyahlembur <perintah>`.

Verifikasi backup: `bun run restore-check <direktori-backup>`. Prosedur restore: hentikan writer, salin `db.sqlite` dan `files/` dari satu backup set, jalankan `restore-check`, smoke test, baru buka traffic.

## Build dan deploy

```sh
bun run build:native:linux-x64      # atau linux-arm64
bun run release-check               # SHA256SUMS, size-report, SBOM di dist/
docker build -t nyahlembur:local .  # pin digest: --build-arg BUN_BUILD_IMAGE=... --build-arg APP_RUNTIME_IMAGE=...@sha256:...
```

Container berjalan sebagai UID 65532 dengan direktori `/var/lib/nyahlembur/{db,uploads,media}` dan `/backups` yang sudah dimiliki UID itu, sehingga named volume langsung bisa ditulis. Bind mount perlu diprovision izinnya di host. Dockerfile menjalankan typecheck dan `bun test` saat build. Isi konfigurasi lewat environment (lihat `.env.example`); `PAYMENT_*` dan `ADMIN_WHATSAPP` wajib pada production. Jalankan `migrate` sebelum `serve` pada deploy pertama (`serve` juga memigrasi saat start). Hanya satu replica yang boleh menulis ke SQLite.

## Batasan yang diketahui

- Login email/No. HP, registrasi, dan reset password adalah tanggung jawab Auth Service (spesifikasi 5.4) dan belum ada di sini.
- Lampiran Figma belum dibandingkan dengan field API.
- Bun 1.1.42 tidak mengenal `--no-compile-autoload-dotenv/bunfig`. Binary mandiri bisa membaca `.env`/`bunfig.toml` dari direktori kerjanya; di image tidak ada berkas itu.
- Rate limit di memori (satu proses). Zona waktu bisnis tetap Asia/Jakarta (UTC+7, tanpa DST); `BUSINESS_TIMEZONE` tidak mengubah perilaku.
- Rekening, WhatsApp admin, paket, kuota, dan titik kumpul asli harus diisi pengelola. Tidak ada refund atau resolusi dana otomatis.
- `bun run bench:read` mengukur latensi baca di loopback pada mesin lokal; ini bukan bukti target PRD p95 < 300 ms end-to-end.
