# Spesifikasi Teknis Backend Mobile — Nyaah Lembur

| Atribut | Nilai |
| --- | --- |
| Versi | 1.2 |
| Tanggal penyusunan | 28 November 2026, Asia/Jakarta |
| Produk | Pemesanan paket wisata Desa Wisata Purwabakti, Pamijahan, Kabupaten Bogor |
| Acuan utama | PRD Nyah Lembur v1.0, 26 November 2026 |
| Backend aplikasi | Bun + Express + TypeScript; executable mandiri untuk produksi |
| Database aplikasi | SQLite melalui driver bawaan `bun:sqlite` pada server backend |
| Build produksi | `bun build --compile --minify`, target Linux amd64/arm64 eksplisit |
| Container produksi | Multi-stage; executable tunggal dalam distroless nonroot, tanpa runtime terpisah atau `node_modules` |
| Autentikasi | Layanan terpisah, mengikuti PRD Google Authentication Backend untuk Flutter |
| Pembayaran MVP | Transfer bank manual, unggah bukti, verifikasi admin |
| Status dokumen | Acuan implementasi, diselaraskan dengan source backend yang telah dibuat (revisi 1.2). Pemeriksaan visual lampiran Figma dan perluasan Auth Service masih menjadi dependensi |
| Dokumentasi API | `openapi.yaml`, Swagger UI di `/docs`, REST client `http/nyaahlembur.http` |

## 1. Sumber, prioritas, dan batas verifikasi

1. [PRD aplikasi yang diberikan pengguna](https://docs.google.com/document/d/1yu8LH0kGWf1xkIlMzbAZV_ymzyVW0myq_AcciOIvZLk/edit?tab=t.0), dibaca pada penyusunan dokumen ini. Ini menjadi acuan fitur dan aturan bisnis.
2. [PRD layanan autentikasi terpisah](https://drive.google.com/file/d/1ecXw0FljkzQtHoAztASeBGopOT20OTMS/view), v1.0, 14 November 2026, dibaca pada penyusunan dokumen ini. Ini menjadi acuan kontrak Google login, token, sesi, refresh, dan logout.
3. Lampiran desain yang ditemukan: **Nyaah Lembur.zip**. Arsip ditemukan, tetapi pengambilan bytes gagal karena kendala koneksi lingkungan kerja dan pembacaan isi arsip tidak tersedia. Dokumen ini **belum mengklaim inspeksi visual langsung** atas lampiran. Pemetaan layar mengikuti lampiran pemetaan Figma dalam PRD aplikasi; field dan perbedaan desain perlu dicocokkan setelah arsip dapat dibaca.
4. PRD awal “PRD - Aplikasi Nyaah Lembur”, 20 November 2026, ditemukan dan dibaca sebagai konteks pendukung. Jika berbeda, PRD aplikasi 26 November mengungguli versi awal; misalnya pembayaran otomatis tidak termasuk MVP.

Penanda dalam dokumen:

| Penanda | Arti |
| --- | --- |
| Acuan PRD | Persyaratan yang tertulis dalam sumber utama |
| Keputusan teknis | Rancangan implementasi untuk menjadikan persyaratan konkret |
| Dependensi | Belum tersedia dalam kontrak layanan referensi atau perlu pemeriksaan desain |

Arahan pengguna bahwa autentikasi terpisah mengungguli rancangan monolit pada PRD aplikasi. Spesifikasi ini memindahkan kepemilikan identitas dan sesi ke Auth Service, tanpa menghapus kebutuhan login alternatif yang tertulis pada PRD aplikasi.

Revisi 1.2 menyelaraskan dokumen dengan implementasi tahap 1–6. Penyimpangan dari revisi 1.1 yang diterima: versi Bun dipin 1.1.42 sehingga lockfile berupa `bun.lockb` dan flag `--no-compile-autoload-*` tidak dipakai (lihat 24.4); tambahan error/field kecil (15, 7.4); endpoint dokumentasi `/docs` dan `/openapi.json` (7.1); variabel `DOCS_ENABLED` (18.1); kolom status implementasi pada 20 dan 21. Aturan bisnis tidak berubah.

Revisi 1.1 mengikuti arahan pengguna untuk runtime Bun, dukungan executable mandiri, dan container ringan. Istilah runtime Node.js dalam PRD aplikasi menjadi referensi historis; implementasi Business API mengikuti Bun. Kontrak dan runtime layanan autentikasi referensi tetap dimiliki proyek layanan tersebut.

## 2. Cakupan implementasi

### 2.1 Modul Business API

- Profil wisatawan khusus aplikasi: nama tampilan dan nomor kontak WhatsApp.
- Beranda, kategori, katalog, pencarian, filter, detail, gambar paket, dan ketersediaan.
- Pemesanan dengan snapshot informasi paket dan harga per kategori peserta.
- Penahanan kuota, kedaluwarsa pembayaran, dan riwayat status.
- Instruksi transfer bank dan unggah bukti maksimum tiga percobaan.
- Antrean verifikasi admin, persetujuan, penolakan, serta audit.
- Tiket digital QR, titik kumpul, kontak admin, dan pemindaian kedatangan.
- Administrasi paket, harga, fasilitas, itinerary, dan kuota harian bawaan paket.
- Migrasi, seed, health check, backup, dan pekerjaan terjadwal.

### 2.2 Kepemilikan Auth Service

Auth Service memiliki pengguna identitas, Google subject, status akun, sesi, hash refresh token, penerbitan JWT, refresh rotation, dan logout. Password dan reset password, jika ditambahkan, juga hanya dimiliki layanan ini. Business API tidak memiliki tabel password, sesi, refresh token, atau reset token.

### 2.3 Di luar MVP aplikasi

Payment gateway, QRIS/e-wallet, refund, pembatalan oleh pengguna, reschedule, ulasan/rating, push notification, WhatsApp otomatis, sinkronisasi offline, Redis, dan banyak replica Business API. Dashboard admin web merupakan proyek UI terpisah; endpoint admin tetap termasuk backend ini.

Rating contoh dalam desain tidak boleh dipresentasikan sebagai ulasan nyata. API mengembalikan `rating_rata: null` sampai tersedia sumber data yang sah.

## 3. Perbedaan PRD dan keputusan integrasi

| Area | Isi sumber | Keputusan spesifikasi |
| --- | --- | --- |
| Autentikasi aplikasi | PRD aplikasi menggabungkan auth dan bisnis | Pisahkan dua layanan dan dua database |
| Login Google | Kedua PRD mendukung | Gunakan kontrak Auth Service yang sudah didefinisikan |
| Login email/No. HP | Wajib di PRD aplikasi; eksplisit di luar MVP PRD auth | Dependensi perluasan Auth Service; tidak membuat endpoint password di Business API |
| Lupa/reset password | Wajib di PRD aplikasi; tidak ada di PRD auth | Dependensi perluasan Auth Service dan SMTP di layanan auth |
| Kelengkapan profil | PRD aplikasi memerlukan nama dan WhatsApp; PRD auth hanya profil Google | `profile_complete` dihitung Business API dari profil aplikasi |
| `role` | PRD aplikasi menaruh role pada pengguna/token; PRD auth tidak menjanjikan role | Simpan role aplikasi secara lokal, selalu periksa database aplikasi |
| Email sebagai identitas | PRD auth mengizinkan email tidak unik | Gunakan pasangan issuer + ID pengguna auth; jangan tautkan akun berdasarkan email |
| `GET /auth/me` | Respons referensi berisi `data.user.id`, `name`, `email`, dan atribut Google | Pertahankan kontrak tersebut; profil aplikasi ada pada `GET /users/me` |
| Metode pembayaran | Desain/PRD awal memuat beberapa metode | PRD utama membatasi transfer bank; hanya metode itu diaktifkan |
| Bukti pembayaran | PRD awal memungkinkan lanjut tanpa bukti | Mengikuti PRD utama: hanya unggah valid mengubah pesanan menjadi `diproses` |
| Nama produk | Sumber memakai Nyah dan Nyaah | Nama tampilan Nyaah Lembur; kode pesanan tetap `NL` |

**Gerbang penerimaan:** alur Google dan bisnis dapat diimplementasikan dengan kontrak auth referensi. Penerimaan penuh seluruh fitur PRD aplikasi mensyaratkan perluasan login email/No. HP, registrasi, dan reset password di Auth Service. Menyembunyikan tombol tersebut untuk pilot Google-only adalah perubahan cakupan produk yang harus diputuskan pemilik produk, bukan diasumsikan selesai oleh backend ini.

## 4. Arsitektur dan deployment

```mermaid
flowchart TD
    M["Flutter mobile"] -->|"Google login, refresh, logout"| A["Auth Service"]
    A --> AD["SQLite auth"]
    M -->|"Bearer access token"| B["Nyaah Lembur Business API"]
    B -->|"GET /auth/me per request"| A
    B --> D["SQLite aplikasi"]
    B --> U["Penyimpanan berkas persisten"]
    P["Client admin"] --> B
```

Keputusan teknis:

- Business API satu proses Bun; Auth Service dideploy sebagai proses terpisah. Masing-masing memiliki database, migrasi, konfigurasi, dan volume sendiri.
- Business API tidak membuka atau me-mount database Auth Service. Tidak ada foreign key lintas layanan.
- Mobile memakai `AUTH_BASE_URL` untuk auth dan `APP_BASE_URL` untuk bisnis. Reverse proxy boleh menyediakan satu domain dengan routing path, tanpa mengubah kepemilikan modul.
- Domain pada contoh adalah placeholder, bukan alamat deployment yang sudah tersedia.
- Antarservice menggunakan HTTPS, atau koneksi loopback/private yang terlindungi pada host yang sama. Token tidak dimasukkan query string.
- Business API menerima access token aplikasi dari Auth Service, bukan Google ID token. Verifikasi Google hanya dilakukan Auth Service.
- Untuk MVP, Business API memvalidasi access token lewat endpoint terlindungi Auth Service yang sudah ada. Tidak membagikan `JWT_SECRET` ke Business API.
- Satu proses Business API juga menjalankan scheduler ringan. Scheduler dan HTTP memakai jalur service/transaksi yang sama.

Komponen implementasi: runtime/package manager/test runner Bun, Express, TypeScript, driver bawaan `bun:sqlite`, validator Zod, middleware multipart dengan batas streaming, pemeriksa signature berkas, logger Pino ke stdout tanpa transport worker eksternal, Helmet, serta `bun test` dan Supertest. Pemeriksaan tipe memakai `bunx tsc --noEmit` dengan TypeScript terpasang sebagai dev dependency. Versi Bun dan dependensi dipin, lockfile (`bun.lockb` pada Bun 1.1.42; `bun.lock` pada Bun yang lebih baru) dikomit, dan pemasangan CI memakai `bun install --frozen-lockfile`. Hindari driver SQLite native eksternal serta dependency `.node` yang memerlukan binding tambahan saat deployment. Detail build dan Dockerfile ada pada bagian 24.

## 5. Integrasi autentikasi dan otorisasi

### 5.1 Kontrak Auth Service yang tersedia

Seluruh endpoint pada tabel ini berada di **Auth Service**, base path `/api/v1`.

| Method | Path | Request | Respons sukses |
| --- | --- | --- | --- |
| POST | `/auth/google` | `{ id_token, device_name? }` | 200, `data.user`, `data.tokens`, `data.is_new_user` |
| POST | `/auth/refresh` | `{ refresh_token }` | 200, `data.tokens` yang baru |
| GET | `/auth/me` | Bearer access token | 200, `data.user` |
| POST | `/auth/logout` | `{ refresh_token }` | 204 tanpa body; tidak memerlukan access token |
| GET | `/health/live` | — | 200 |
| GET | `/health/ready` | — | 200 atau 503 |

Contoh login sesuai kontrak referensi:

```json
{
  "data": {
    "user": {
      "id": "2be3064a-3abe-4d78-8d26-37dd774837d0",
      "email": "wisatawan@example.com",
      "email_verified": true,
      "name": "Ajeng",
      "picture_url": null,
      "created_at": "2026-11-28T00:00:00.000Z"
    },
    "tokens": {
      "token_type": "Bearer",
      "access_token": "<access-token-aplikasi>",
      "expires_in": 900,
      "refresh_token": "<refresh-token-aplikasi>",
      "refresh_expires_at": "2026-12-28T00:00:00.000Z"
    },
    "is_new_user": true
  },
  "request_id": "<request-id-auth>"
}
```

TTL access token default 900 detik. Sesi memiliki batas absolut 30 hari; refresh merotasi token tanpa memperpanjang batas sesi. Reuse token lama mencabut sesi. Auth Service memeriksa sesi dan status pengguna pada setiap request terlindungi sehingga pencabutan berlaku pada request baru.

### 5.2 Validasi sesi oleh Business API

Untuk setiap request terlindungi:

1. Wajibkan tepat satu Bearer token dengan panjang dibatasi. Abaikan semua header identitas/role kiriman client.
2. Panggil `GET {AUTH_BASE_URL}/api/v1/auth/me` dengan Bearer yang sama dan `X-Request-ID` korelasi. URL auth berasal konfigurasi tetap, tidak dari input.
3. Terapkan timeout total default 2.000 ms, batasi ukuran respons, larang redirect, dan jangan retry otomatis. Jangan membuka transaksi SQLite selama menunggu jaringan.
4. Respons 200 wajib memenuhi schema referensi, termasuk `data.user.id` yang valid. Respons rusak diperlakukan sebagai gangguan integrasi.
5. Cari/buat `app_users` dengan `(auth_issuer, auth_user_id)` unik. `auth_issuer` adalah identitas layanan tepercaya dari konfigurasi; `auth_user_id` berasal respons auth. Jangan memercayai JWT yang hanya di-decode.
6. Buat profil lokal dengan role `wisatawan` dan nama awal dari Google jika tersedia. Pembentukan pertama dilakukan dengan upsert atomik, tanpa menimpa profil aplikasi yang sudah diedit.
7. Periksa `app_users.is_active`; untuk endpoint admin periksa `app_users.role = admin` dari database.
8. Semua akses objek wisatawan memfilter `user_id` lokal yang telah dipetakan.

Tidak ada positive cache sesi pada MVP. Dengan demikian logout/disable yang selesai sebelum validasi request baru akan terdeteksi; request yang sudah lolos validasi sebelum pencabutan dapat menyelesaikan prosesnya. Business API tetap tersedia untuk katalog publik ketika auth terganggu.

| Hasil Auth Service | Perilaku Business API |
| --- | --- |
| 200 dengan schema valid | Lanjut dengan principal lokal |
| 401 `ACCESS_TOKEN_EXPIRED` | Teruskan 401 dan kode yang sama |
| 401 invalid/revoked/mismatch | 401 `UNAUTHENTICATED` |
| 403 `ACCOUNT_DISABLED` | 403 `ACCOUNT_DISABLED` |
| 429 | 429 `RATE_LIMITED`; teruskan `Retry-After` yang valid |
| 5xx, timeout, DNS/koneksi gagal, atau schema rusak | 503 `AUTH_SERVICE_UNAVAILABLE`; jangan menghapus sesi lokal di mobile |
| Kode lain yang tidak ada dalam kontrak | 503 `AUTH_SERVICE_UNAVAILABLE` dan catat event integrasi tanpa token |

`GET /auth/me` belum dikhususkan sebagai introspection API; penggunaan per-request ini adalah keputusan integrasi baru yang kompatibel dengan endpoint tersedia. Beban auth dan rate limit route `/auth/me` harus diuji. Batas referensi 20/menit untuk login/refresh/logout tidak boleh keliru diterapkan sebagai batas gabungan seluruh request bisnis.

### 5.3 Profil aplikasi

`GET /api/v1/users/me` menggabungkan email read-only dari Auth Service dan nama/WhatsApp lokal. Nama Google hanya nilai awal; login ulang tidak menimpa nama yang dipilih pengguna.

```json
{
  "data": {
    "id": "6131109b-8175-4a3b-97cb-bf93f74b8f12",
    "nama_lengkap": "Ajeng Sumawi",
    "email": "wisatawan@example.com",
    "email_verified": true,
    "no_whatsapp": "+6281234567890",
    "role": "wisatawan",
    "profile_complete": true
  },
  "request_id": "<request-id-bisnis>"
}
```

`id` di atas adalah ID profil lokal dan berbeda dari `data.user.id` Auth Service. Mobile tidak mengirim salah satu ID tersebut sebagai pemilik pesanan.

`PUT /users/me` menerima `{ "nama_lengkap": "Ajeng Sumawi", "no_whatsapp": "+6281234567890" }`. Nama wajib 2–100 karakter setelah trim; WhatsApp dinormalisasi ke format internasional, menerima input Indonesia `08...`, `628...`, atau `+628...`; panjang maksimum 15 digit sesuai format nomor internasional. Validasi format tidak membuktikan kepemilikan nomor karena OTP tidak termasuk MVP. Field email, role, dan status aktif tidak boleh diubah lewat endpoint ini.

`profile_complete = nama_lengkap valid AND no_whatsapp valid`. Profil lengkap wajib sebelum membuat pesanan; browsing dan pembacaan profil tidak memerlukannya. Nomor ini kontak bisnis dan **tidak otomatis menjadi identifier login**. Pada rancangan Google-only, kontak WhatsApp tidak diberi constraint unik karena bukan identitas terverifikasi.

### 5.4 Perluasan Auth Service untuk memenuhi PRD aplikasi

Berikut **kontrak usulan tambahan**, belum ada pada PRD auth referensi. Implementasi dan migrasinya menjadi tanggung jawab Auth Service.

| Method | Path usulan | Body | Keluaran yang diperlukan |
| --- | --- | --- | --- |
| POST | `/auth/register` | `nama_lengkap, email, no_whatsapp, password` | 201; identitas stabil serta tokens; kebijakan aktivasi/validasi identifier harus ditetapkan |
| POST | `/auth/login` | `identifier, password, device_name?` | 200; envelope user/tokens konsisten dengan Google login |
| POST | `/auth/forgot-password` | `email` | Selalu 200 dengan pesan generik |
| POST | `/auth/reset-password` | `token, password_baru, konfirmasi_password` | 200; token sekali pakai dan seluruh sesi lama dicabut |

Aturan tambahan dari PRD aplikasi: password minimum 8 karakter dengan huruf dan angka, berbeda dari sebelumnya; token reset 60 menit; hash password adaptif; token reset hanya hash tersimpan; login gagal tidak membocorkan keberadaan akun. Email/HP login harus memiliki normalisasi dan uniqueness di Auth Service, beserta kebijakan verifikasi dan pemulihan yang eksplisit.

Perbedaan schema penting: PRD auth saat ini mewajibkan `google_sub` dan mengizinkan email tidak unik. Mendukung password mengharuskan migrasi model identitas; jangan sekadar menambah kolom password lalu menggabungkan akun otomatis berdasarkan email. Pilih model `users` + `auth_identities` atau rancangan setara, dengan proses linking terautentikasi jika dibutuhkan kemudian. ID pengguna yang sudah ada tetap stabil.

Kontak WhatsApp lokal dan nomor login memiliki makna berbeda. Jika produk mensyaratkan satu nomor bersama, diperlukan kontrak update nomor terverifikasi di Auth Service dan sinkronisasi yang idempotent; tidak dibuat sebagai transaksi lintas dua database. Sampai kontrak tersedia, profil aplikasi hanya mengubah nomor kontak.

### 5.5 Hak akses aplikasi

| Kemampuan | Publik | Wisatawan aktif | Admin aktif |
| --- | --- | --- | --- |
| Kategori, katalog, detail, availability, gambar katalog, health | Ya | Ya | Ya |
| Home personal dan profil sendiri | — | Ya | Ya |
| Membuat/melihat pesanan sendiri, unggah bukti, tiket sendiri | — | Ya | Ya, hanya milik sendiri melalui route wisatawan |
| Melihat seluruh pesanan, bukti, verifikasi, kelola paket, scan | — | — | Ya melalui `/admin` |

Provisioning admin dilakukan lewat perintah operasional lokal berdasarkan issuer + ID auth yang terverifikasi. Tidak ada default password admin, role dari email, atau endpoint promosi role untuk wisatawan. Perubahan role dicatat di audit dan efektif pada request berikutnya.

## 6. Standar kontrak Business API

Base path `/api/v1`. Request JSON menggunakan UTF-8 kecuali unggah multipart. Setiap respons non-204 memiliki `request_id`; header `X-Request-ID` selalu tersedia. Server membuat UUID jika header masuk tidak valid. Response auth tetap mengikuti layanan pemiliknya.

```json
{
  "data": [],
  "meta": { "page": 1, "limit": 20, "total": 0, "total_pages": 0 },
  "request_id": "<uuid>"
}
```

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Data pemesanan belum valid.",
    "details": [{ "field": "peserta", "reason": "Minimal satu peserta." }]
  },
  "request_id": "<uuid>"
}
```

Ketentuan umum:

- ID resource: UUID string. Tanggal kunjungan: kalender valid `YYYY-MM-DD`; timestamp respons: ISO 8601 UTC; timestamp database: epoch detik.
- Zona aturan bisnis: `Asia/Jakarta`. H+1 memakai tanggal Jakarta, bukan tanggal UTC atau jam perangkat. Jam paket adalah `HH:mm` lokal; `waktu_mulai_at` menyertakan offset `+07:00` bila dikirim sebagai datetime.
- Semua uang integer rupiah, `currency: IDR`. Tidak menerima desimal, NaN, infinity, angka negatif, atau hasil perkalian di luar safe integer JavaScript.
- Pagination `page >= 1`, `limit` default 20 dan maksimum 100. `total_pages = ceil(total/limit)`. Urutan stabil memakai kolom utama + `id` sebagai tie breaker.
- Respons koleksi kosong adalah 200 dengan `data: []`, bukan 404.
- Body JSON maksimum 32 KiB; jumlah peserta maksimum teknis 1.000 per pesanan serta tetap dibatasi kuota. String nama pemesan 2–100, catatan maksimum 1.000, alasan penolakan 5–500 karakter.
- Field tidak dikenal ditolak, kecuali `harga`, `harga_satuan`, `subtotal`, dan `total` pada body pembuatan pesanan: field finansial client tersebut diabaikan untuk mempertahankan perilaku eksplisit PRD. `user_id`, status, dan role kiriman client tetap ditolak.
- `Cache-Control: no-store` untuk profil, home personal, pesanan, bukti, tiket, dan semua respons terlindungi. Metadata katalog publik dapat memakai cache pendek maksimum 60 detik; availability selalu no-store.
- Semua query memakai parameter binding. Nilai sort/enum memakai allowlist.

## 7. Katalog, beranda, dan media

### 7.1 Daftar endpoint publik dan pengguna

| Method | Path | Akses | Keterangan |
| --- | --- | --- | --- |
| GET | `/users/me` | Login | Profil gabungan aplikasi dan auth |
| PUT | `/users/me` | Login | Update nama dan kontak WhatsApp lokal |
| GET | `/home` | Login | Sapaan, kategori, rekomendasi, pilihan |
| GET | `/categories` | Publik | Kategori berurutan |
| GET | `/packages` | Publik | Katalog aktif, pencarian, filter, pagination |
| GET | `/packages/:id` | Publik | Detail paket aktif |
| GET | `/packages/:id/availability` | Publik | Sisa kuota tanggal tertentu |
| GET | `/media/:id` | Publik | Bytes gambar katalog yang dipublikasikan |
| GET | `/contact/admin` | Login | Nomor dan tautan WhatsApp admin |
| GET | `/docs` | Publik, dapat dimatikan | Swagger UI (di luar `/api/v1`); dimuat dari CDN unpkg dengan CSP khusus route ini |
| GET | `/openapi.json` | Publik, dapat dimatikan | Spesifikasi OpenAPI 3.0.3 hasil parsing `openapi.yaml` yang dibundel ke binary |

`/docs` dan `/openapi.json` aktif secara default selain `NODE_ENV=production`; atur `DOCS_ENABLED` untuk mengubahnya. Keduanya tidak memerlukan auth dan tidak memuat data pengguna.

`GET /home` mengembalikan `sapaan`, `rekomendasi`, `categories`, `pilihan_untuk_anda`. MVP memakai kurasi deterministik dari paket aktif (`is_recommended`, `display_order`); tidak ada rekomendasi AI atau personalisasi tersembunyi. Maksimum 10 paket per kelompok. Sapaan memakai nama profil atau “Wisatawan”.

`GET /categories` mengembalikan objek `{ id, nama, urutan }`, diurutkan `urutan, id`. Seed: Alam, Edukasi/Pertanian, Kuliner, Homestay. Kategori kosong tetap boleh tampil.

### 7.2 GET /packages

| Query | Aturan |
| --- | --- |
| `q` | Opsional, trim, maksimum 100 karakter; pencarian substring nama tanpa membedakan kapital |
| `kategori_id` | UUID kategori; kategori valid tanpa paket menghasilkan koleksi kosong |
| `harga_min`, `harga_max` | Integer rupiah nonnegatif; min tidak boleh melebihi max |
| `durasi` | `semua`, `hingga_4_jam`, `lebih_4_jam`, `menginap`; default `semua` |
| `page`, `limit` | Standar pagination |

Harga filter = `MIN(package_prices.harga)` per paket, tidak termasuk biaya layanan. `hingga_4_jam`: nonmenginap dengan durasi <= 4; `lebih_4_jam`: nonmenginap dengan durasi > 4; `menginap`: flag menginap aktif. `%` dan `_` dalam `q` diperlakukan literal, bukan wildcard client.

```json
{
  "data": [{
    "id": "42d8e8e2-c71d-45a7-b872-57e6954f3f03",
    "nama": "Paket Agrowisata",
    "category": { "id": "88980ebf-9af2-44a3-8aa5-7b9fe84bccf1", "nama": "Edukasi/Pertanian" },
    "ringkasan": "Menjelajah pertanian Desa Purwabakti.",
    "durasi_jam": 4,
    "durasi_label": "4 jam",
    "menginap": false,
    "harga_mulai": 100000,
    "currency": "IDR",
    "cover_url": null,
    "rating_rata": null
  }],
  "meta": { "page": 1, "limit": 20, "total": 1, "total_pages": 1 },
  "request_id": "<uuid>"
}
```

### 7.3 GET /packages/:id

Respons berisi field kartu ditambah `deskripsi`, `pricing_model`, `prices`, `facilities`, `itineraries`, `images`, `jam_mulai`, `kuota_harian`, `meeting_point`, dan `version`.

```json
{
  "data": {
    "id": "42d8e8e2-c71d-45a7-b872-57e6954f3f03",
    "nama": "Paket Agrowisata",
    "deskripsi": "Contoh deskripsi; konten final disediakan pengelola.",
    "pricing_model": "dewasa_anak",
    "prices": [
      { "tipe_peserta": "dewasa", "harga": 150000, "keterangan": "Dewasa" },
      { "tipe_peserta": "anak", "harga": 100000, "keterangan": "Usia 3–12 tahun" }
    ],
    "facilities": [{ "nama": "Pemandu", "urutan": 1 }],
    "itineraries": [{ "hari_ke": 1, "jam_mulai": "08:00", "jam_selesai": "09:00", "kegiatan": "Titik temu dan pengarahan", "urutan": 1 }],
    "images": [],
    "jam_mulai": "08:00",
    "durasi_jam": 4,
    "durasi_label": "4 jam",
    "menginap": false,
    "kuota_harian": 30,
    "meeting_point": null,
    "version": 1
  },
  "request_id": "<uuid>"
}
```

Contoh detail di atas disingkat pada field kartu yang sudah didefinisikan. Paket nonaktif: 404 pada route publik; pesanan lama tetap menampilkan snapshot. `pricing_model=umum` hanya menerima satu tipe harga `umum`; `dewasa_anak` wajib memiliki dua harga yang sesuai. Jangan mencampur tipe `umum` dengan dewasa/anak dalam satu paket.

Tambahan `hari_ke` itinerary adalah keputusan teknis untuk mengakomodasi paket menginap. Reservasi menginap MVP mengonsumsi kuota berdasarkan **tanggal mulai kunjungan**, sesuai aturan paket+tanggal dalam PRD. Ini bukan inventori kamar per malam; inventori kamar lintas malam memerlukan model baru.

### 7.4 GET /packages/:id/availability?date=YYYY-MM-DD

```json
{
  "data": {
    "package_id": "42d8e8e2-c71d-45a7-b872-57e6954f3f03",
    "date": "2026-12-05",
    "kuota_harian": 30,
    "terpakai": 12,
    "tersedia": 18,
    "can_book": true,
    "server_time": "2026-11-28T00:00:00.000Z"
  },
  "request_id": "<uuid>"
}
```

Tanggal valid tetapi kurang dari minimum pemesanan menghasilkan `can_book=false` dan `reason=LEAD_TIME_NOT_MET`; kuota habis menghasilkan `can_book=false` dan `reason=QUOTA_FULL`; tanggal sintaks/kalender salah menghasilkan 400. Availability adalah informasi sementara; POST booking memeriksa ulang kuota dalam transaksi. Pending payment yang sudah melewati expiry tidak dihitung, walaupun scheduler belum memutakhirkan status fisiknya.

### 7.5 Media katalog

Tambahan teknis untuk kebutuhan gambar mobile: `POST /admin/media` menerima satu field multipart `file`, JPEG/PNG/WebP <= 5 MiB; mengembalikan 201 `{ id, url, mime, size_bytes }`. Hanya admin. Berkas disimpan dengan nama server acak. Admin mengaitkan `image_ids` dalam create/update paket; media harus merupakan upload admin yang valid. `GET /media/:id` hanya menyajikan media yang terhubung ke paket aktif, sehingga upload yang belum dipakai tidak otomatis publik. Gunakan header MIME yang benar dan `X-Content-Type-Options: nosniff`. Bukti transfer memakai storage/route berbeda dan tidak pernah dilayani route publik ini.

## 8. Pemesanan dan perhitungan biaya

### 8.1 POST /bookings

Akses: login, profil lengkap. Header `Idempotency-Key` opsional menurut PRD, **wajib dikirim mobile sebagai standar integrasi** untuk mencegah pesanan ganda saat retry. Tanpa header, backend tetap menerima, tetapi dua request dapat menghasilkan dua pesanan berbeda.

```json
{
  "package_id": "42d8e8e2-c71d-45a7-b872-57e6954f3f03",
  "tanggal_kunjungan": "2026-12-05",
  "peserta": [
    { "tipe_peserta": "dewasa", "jumlah": 2 },
    { "tipe_peserta": "anak", "jumlah": 1 }
  ],
  "nama_pemesan": "Ajeng Sumawi",
  "no_whatsapp": "081234567890",
  "catatan": "Membawa satu bayi di bawah tiga tahun."
}
```

Validasi:

- Paket aktif, harga tersedia, tanggal minimal H+1 Jakarta menggunakan `MIN_BOOKING_LEAD_DAYS`.
- `peserta` maksimum 3 entri input; tipe unik, integer jumlah >= 0; entri nol dihapus sebelum penyimpanan, total minimal 1. Tipe di luar model harga ditolak sekalipun jumlah nol.
- Anak usia 3–12; bayi di bawah 3 dicatat di catatan dan tidak mengonsumsi kuota peserta. Tidak mengumpulkan tanggal lahir/nama per peserta pada MVP.
- Jumlah total <= kuota tersisa dan batas teknis input.
- Nama pemesan boleh berbeda dari pemilik akun; nomor kontak pemesanan merupakan snapshot, tidak mengubah profil.
- Harga, biaya layanan, expiry, identitas pemilik, kode pesanan, dan status hanya berasal server.

Perhitungan:

`subtotal_tipe = jumlah × harga_satuan_snapshot`

`subtotal_peserta = Σ subtotal_tipe`

`total = subtotal_peserta + biaya_layanan_snapshot`

Biaya layanan MVP default dan seed Rp0. Usulan konfigurasi biaya selain nol tidak diaktifkan tanpa keputusan produk. Contoh PRD: 2 dewasa × 150.000 + 1 anak × 100.000 = Rp400.000.

Respons awal 201:

```json
{
  "data": {
    "id": "a7327310-4ebd-43b2-b96c-d83fe14d0919",
    "kode_pesanan": "NL-20261128-0001",
    "status": "menunggu_pembayaran",
    "nama_paket": "Paket Agrowisata",
    "tanggal_kunjungan": "2026-12-05",
    "waktu_mulai": "08:00",
    "durasi_label": "4 jam",
    "peserta": [
      { "tipe_peserta": "dewasa", "jumlah": 2, "harga_satuan": 150000, "subtotal": 300000 },
      { "tipe_peserta": "anak", "jumlah": 1, "harga_satuan": 100000, "subtotal": 100000 }
    ],
    "total_peserta": 3,
    "subtotal_peserta": 400000,
    "biaya_layanan": 0,
    "total": 400000,
    "currency": "IDR",
    "expires_at": "2026-11-28T00:30:00.000Z",
    "server_time": "2026-11-28T00:00:00.000Z",
    "version": 1
  },
  "request_id": "<uuid>"
}
```

### 8.2 Transaksi pembuatan dan kuota

Setelah validasi auth di luar transaksi, lakukan `BEGIN IMMEDIATE`, kemudian:

1. Periksa idempotency key beserta hash body kanonis jika disertakan.
2. Ambil waktu server sekali, baca ulang status paket, harga, dan kebijakan kunjungan.
3. Tandai pesanan belum dibayar yang expired pada paket+tanggal yang relevan sebagai kedaluwarsa dan catat event dalam transaksi yang sama.
4. Hitung peserta semua pesanan aktif paket+tanggal: `menunggu_pembayaran` yang `expires_at > now`, `diproses`, `berhasil`, `selesai`.
5. Tolak 409 bila `terpakai + jumlah_baru > kuota_harian`.
6. Naikkan counter kode pesanan tanggal Jakarta dalam transaksi, bukan menggunakan `COUNT(*)+1`.
7. Insert booking, detail pemesan, baris peserta, snapshot rekening, event awal, dan idempotency record.
8. Commit. Kegagalan apa pun mengakibatkan rollback seluruh perubahan.

SQLite mengizinkan satu writer pada satu waktu. `BEGIN IMMEDIATE` memulai transaksi tulis sebelum pemeriksaan kuota sehingga dua writer tidak sama-sama memakai hasil baca lama. Transaksi harus pendek; tidak melakukan request auth, akses berkas, atau pekerjaan jaringan di dalamnya. Rujukan teknis: [SQLite Transaction](https://www.sqlite.org/lang_transaction.html).

Kode `NL-YYYYMMDD-NNNN` memakai tanggal pembuatan Jakarta, counter 0001–9999 per hari. Jika kapasitas format habis, kembalikan 503 `BOOKING_CODE_CAPACITY_REACHED`, tanpa data parsial; perluasan format merupakan keputusan berikutnya.

### 8.3 Snapshot dan pemisahan detail

Keputusan normalisasi: data inti berada di `bookings`, data pemesan di `booking_details` (1:1), dan jumlah/harga per tipe di `booking_participants` (1:N). Ini menjaga pemisahan detail pemesanan sekaligus mendukung tarif umum.

Snapshot saat pesan: nama paket, ringkasan, jam mulai, durasi, tipe/harga/subtotal, kontak pemesan, biaya layanan, total, dan rekening tujuan. Paket/harga yang berubah tidak mengubah pesanan lama.

Titik kumpul sengaja dibaca dari data paket terkini karena PRD mengizinkan admin mengisinya sesudah pesanan. Respons tiket menyertakan `meeting_point_updated_at`. Perubahan titik kumpul diaudit; antarmuka menampilkan informasi terbaru. MVP tidak menjanjikan notifikasi otomatis atas perubahannya.

### 8.4 Daftar dan detail

| Method | Path | Respons |
| --- | --- | --- |
| GET | `/bookings?tab=&page=&limit=` | Ringkasan pesanan milik pemanggil, terbaru dahulu |
| GET | `/bookings/:id` | Snapshot lengkap, peserta, total, status, expiry, latest payment, alasan penolakan, `ticket_available`, `can_upload_proof`, `remaining_uploads`, version |

| Nilai `tab` | Status yang tercakup |
| --- | --- |
| `menunggu_pembayaran` | `menunggu_pembayaran` |
| `diproses` | `diproses` |
| `selesai` | `berhasil`, `selesai`; label UI Berhasil/Selesai |
| `semua` | Semua status termasuk `kedaluwarsa` |

Default tab `semua`. Filter ke status efektif dilakukan setelah pemutakhiran expiry agar tab dan total konsisten. Kepemilikan diperiksa pada query; ID tidak ada dan ID milik orang lain sama-sama 404. Admin harus memakai route admin untuk objek milik pengguna lain.

## 9. State machine pesanan, pembayaran, dan tiket

```mermaid
stateDiagram-v2
    [*] --> menunggu_pembayaran: Pesanan dibuat
    menunggu_pembayaran --> diproses: Bukti valid diterima
    menunggu_pembayaran --> kedaluwarsa: Waktu habis tanpa bukti
    diproses --> menunggu_pembayaran: Admin menolak dan membuka waktu baru
    diproses --> berhasil: Admin menyetujui dan tiket terbit
    berhasil --> selesai: Scan valid atau lewat hari kunjungan
    kedaluwarsa --> [*]
    selesai --> [*]
```

| Kejadian | Syarat atomik | Efek |
| --- | --- | --- |
| Booking dibuat | Paket/harga/tanggal/kuota valid | Pending, expiry `now + 30 menit` |
| Bukti diunggah | Pending, `now < expires_at`, jumlah unggah < 3 | Payment menunggu verifikasi; booking diproses; expiry booking NULL |
| Bukti disetujui | Payment terbaru pending dan booking diproses | Payment disetujui; booking berhasil; satu tiket |
| Bukti ditolak | Payment terbaru pending dan booking diproses; alasan wajib | Payment ditolak; booking pending; expiry baru 30 menit |
| Waktu bayar habis | Pending dan `expires_at <= now` | Booking kedaluwarsa; tidak lagi memakai kuota |
| Scan tiket | Booking berhasil, tanggal kunjungan hari ini Jakarta, belum dipakai | Ticket used; booking selesai |
| Selesai otomatis | Booking berhasil, tanggal lokal sudah sesudah tanggal kunjungan | Booking selesai; completion reason auto; tiket tidak ditandai dipindai |

Pemeriksaan tanggal scan adalah keputusan teknis untuk mencegah tiket dipakai sebelum hari kunjungan. Karena tidak ada jam tutup dalam PRD, validitas scan MVP berlaku sepanjang tanggal kunjungan Jakarta. Paket menginap juga memakai tanggal mulai sebagai tanggal check-in.

Pesanan `diproses` tidak kedaluwarsa karena timer pembayaran. Pengelola perlu memverifikasi antrean; bila tanggal kunjungan sudah lewat sebelum persetujuan, endpoint approve menolak `VISIT_DATE_PASSED` dan mengarahkan kasus ke penyelesaian manual pengelola. Refund/settlement dana tidak ditambahkan diam-diam sebagai fitur MVP.

Pada penolakan ketiga, PRD tetap mensyaratkan kembali pending dengan 30 menit, tetapi upload berikutnya dilarang. Pertahankan aturan itu secara eksplisit: `remaining_uploads=0`, `can_upload_proof=false`, tampilkan Hubungi Admin, lalu pesanan kedaluwarsa jika tidak ada penyelesaian operasional. Jangan membuka percobaan keempat atau mengeluarkan tiket otomatis. Kebijakan penanganan transfer yang sudah benar tetapi ditolak perlu prosedur pengelola di luar fitur refund MVP.

## 10. Pembayaran dan berkas bukti

### 10.1 GET /bookings/:id/payment

```json
{
  "data": {
    "booking_id": "a7327310-4ebd-43b2-b96c-d83fe14d0919",
    "metode": "transfer_bank",
    "bank": "<bank-yang-dikonfigurasi>",
    "nomor_rekening": "<rekening-pengelola>",
    "atas_nama": "<nama-pemilik-rekening>",
    "total": 400000,
    "currency": "IDR",
    "status": "menunggu_pembayaran",
    "expires_at": "2026-11-28T00:30:00.000Z",
    "server_time": "2026-11-28T00:00:00.000Z",
    "remaining_seconds": 1800,
    "jumlah_unggah": 0,
    "remaining_uploads": 3,
    "can_upload_proof": true
  },
  "request_id": "<uuid>"
}
```

Rekening disalin saat booking. Perubahan konfigurasi berlaku untuk booking baru. Endpoint mengembalikan data informatif untuk seluruh status booking milik pemanggil; `can_upload_proof` hanya true pada state yang valid. Tidak ada penerbitan tiket atau pengakuan dana masuk pada endpoint ini.

### 10.2 POST /bookings/:id/payment-proof

- Akses pemilik pesanan; `multipart/form-data` dengan tepat satu field berkas `bukti`.
- Format JPEG (`.jpg`/`.jpeg`), PNG (`.png`), atau PDF (`.pdf`), maksimum **5 MiB = 5.242.880 bytes**. Batas ini memperjelas satuan “5 MB” di PRD.
- Periksa ekstensi, declared MIME, signature bytes, dan hasil pembacaan format; jangan hanya memercayai header. Tolak file kosong dan tipe yang saling tidak cocok.
- Nama/path dari pengguna tidak digunakan. Gunakan UUID acak, folder privat, permission minimum, serta tidak mengikuti symlink/path traversal.
- `Idempotency-Key` dianjurkan untuk retry upload; hash payload mencakup booking ID dan SHA-256 bytes berkas tervalidasi, bukan multipart boundary.
- Validasi auth/kepemilikan sebelum membaca body besar. Streaming ke staging dengan pembatasan ukuran dan timeout; validasi format di luar transaksi.
- Pindahkan berkas ke lokasi final privat secara atomik pada filesystem yang sama sebelum transaksi DB. Di transaksi, periksa ulang state/expiry/count, insert payment, update booking, event, dan idempotency record. Kegagalan DB menghapus file final yang belum direferensikan; orphan akibat crash dibersihkan job setelah masa aman.
- Database dan filesystem bukan satu transaksi. Pola di atas mencegah commit menunjuk file yang belum dipindah; file orphan masih mungkin saat crash. Rekonsiliasi dan backup menangani sisa tersebut.
- Deadline diperiksa ketika berkas selesai divalidasi dan transaksi dimulai. Upload yang mulai sebelum deadline tetapi selesai setelahnya ditolak 409 dan berkas dibuang.

Respons awal 201:

```json
{
  "data": {
    "payment_id": "90b6b6a9-2b1b-4d89-92c3-8d63ce2f1370",
    "booking_id": "a7327310-4ebd-43b2-b96c-d83fe14d0919",
    "status_pembayaran": "menunggu_verifikasi",
    "status_pesanan": "diproses",
    "uploaded_at": "2026-11-28T00:10:00.000Z",
    "expires_at": null,
    "jumlah_unggah": 1,
    "proof_url": "/api/v1/bookings/a7327310-4ebd-43b2-b96c-d83fe14d0919/payments/90b6b6a9-2b1b-4d89-92c3-8d63ce2f1370/proof"
  },
  "request_id": "<uuid>"
}
```

`payments.nominal` adalah nominal tagihan yang diharapkan, bukan nominal transfer hasil OCR. Admin memeriksa mutasi/bukti secara manual dan hanya menyetujui bila sama persis. MVP tidak mengklaim memvalidasi keaslian bukti atau menghubungi bank.

### 10.3 Akses bukti privat

| Method | Path | Akses |
| --- | --- | --- |
| GET | `/bookings/:id/payments/:paymentId/proof` | Pemilik booking; relasi payment juga harus cocok |
| GET | `/admin/payments/:id/proof` | Admin |

Respons bytes menggunakan MIME tervalidasi, `Content-Disposition: attachment` dengan nama aman server, `Cache-Control: no-store`, dan `nosniff`. Jangan mengembalikan absolute filesystem path. PDF tidak di-embed sebagai konten aktif pada domain API. File hilang menghasilkan 503 `PROOF_UNAVAILABLE` dan alert operasional, tanpa mengubah status payment otomatis.

## 11. Endpoint admin dan verifikasi

Semua route `/admin` membutuhkan auth valid, profil aplikasi aktif, dan role lokal admin.

| Method | Path | Parameter / perilaku |
| --- | --- | --- |
| GET | `/admin/bookings` | `status`, `date` (tanggal kunjungan), `q` kode/nama snapshot, `page`, `limit`; terbaru dahulu |
| GET | `/admin/bookings/:id` | Detail seluruh snapshot dan riwayat event/payment |
| GET | `/admin/payments` | `status` enum; default menunggu_verifikasi; tertua dahulu |
| GET | `/admin/payments/:id` | Detail pembayaran, jumlah yang diharapkan, booking, dan route bukti privat |
| POST | `/admin/payments/:id/approve` | Body `{}`; menyetujui bukti terbaru dan menerbitkan tiket |
| POST | `/admin/payments/:id/reject` | Body `{ alasan }`; menolak dan membuka window baru |
| GET | `/admin/packages` | Termasuk aktif/nonaktif; filter dan pagination |
| GET | `/admin/packages/:id` | Detail untuk editor termasuk version |
| POST | `/admin/packages` | Create paket lengkap; 201 |
| PUT | `/admin/packages/:id` | Replace field yang dapat diedit, harga/fasilitas/itinerary/images; 200 |
| PATCH | `/admin/packages/:id/status` | `{ is_aktif, version }` |
| PUT | `/admin/packages/:id/meeting-point` | `{ nama, alamat, keterangan, version }`; nilai nullable untuk belum tersedia |
| POST | `/admin/media` | Unggah satu gambar katalog |
| POST | `/admin/tickets/scan` | `{ kode_qr }` |

### 11.1 Approve

Dalam satu transaksi `BEGIN IMMEDIATE`: pastikan payment terbaru menunggu verifikasi dan booking `diproses`; cek tanggal kunjungan belum lewat; set payment disetujui beserta admin/waktu; update booking `berhasil`; buat tepat satu tiket dengan token kriptografis 32 bytes; tulis event dan audit; commit. Token menggunakan base64url dan tidak memuat data pribadi/kode booking.

Respons 200 memuat `payment_id`, `status_pembayaran=disetujui`, `booking_id`, `status_pesanan=berhasil`, `ticket_id`. Pengulangan approve atas payment yang sama yang sudah disetujui mengembalikan resource/tiket yang sama, tanpa tiket baru. Jika booking sudah selesai setelah approval, kembalikan status terkini. Approve setelah reject, atau keputusan pada payment historis yang sudah digantikan, menghasilkan 409 `INVALID_STATE`.

### 11.2 Reject

Body `{ "alasan": "Nominal pada bukti belum sesuai total tagihan." }`. Alasan wajib dan tidak boleh memuat token/path. Transaksi menandai payment ditolak, mengisi admin/waktu/alasan, mengubah booking menjadi pending, dan expiry `now + 30 menit`. Kuota tetap ditahan sepanjang proses ini. Jangan membuat payment baru sampai unggahan berikutnya.

Reject ulang dengan payment dan alasan sama mengembalikan keputusan semula **tanpa memperpanjang expiry lagi**. Alasan berbeda sesudah keputusan final menghasilkan 409. Approve dan reject bersamaan hanya boleh menghasilkan satu keputusan pemenang; request yang kalah mendapat state conflict. Audit memuat actor, target, status sebelum/sesudah, waktu, alasan, dan request ID.

### 11.3 Payload administrasi paket

```json
{
  "category_id": "88980ebf-9af2-44a3-8aa5-7b9fe84bccf1",
  "nama": "Paket Agrowisata",
  "ringkasan": "Wisata pertanian bersama pemandu lokal.",
  "deskripsi": "Konten final dari pengelola.",
  "pricing_model": "dewasa_anak",
  "durasi_jam": 4,
  "durasi_label": "4 jam",
  "menginap": false,
  "jam_mulai": "08:00",
  "kuota_harian": 30,
  "is_aktif": true,
  "is_recommended": true,
  "display_order": 1,
  "prices": [
    { "tipe_peserta": "dewasa", "harga": 150000, "keterangan": "Dewasa" },
    { "tipe_peserta": "anak", "harga": 100000, "keterangan": "Usia 3–12 tahun" }
  ],
  "facilities": [{ "nama": "Pemandu", "urutan": 1 }],
  "itineraries": [{ "hari_ke": 1, "jam_mulai": "08:00", "jam_selesai": "09:00", "kegiatan": "Pengarahan", "urutan": 1 }],
  "image_ids": [],
  "meeting_point": null
}
```

Update menambahkan `version` dari pembacaan terakhir. Semua mutasi paket memakai optimistic concurrency; versi usang ditolak 409 `VERSION_CONFLICT`, bukan menimpa perubahan admin lain. Update child collections dilakukan atomik. Harga nonnegatif, kuota >= 1, durasi valid, urutan deterministik. Paket aktif wajib memiliki harga sesuai model.

Penurunan `kuota_harian` ditolak jika lebih kecil dari peserta aktif pada salah satu tanggal kunjungan hari ini/masa depan. Pemeriksaan dan perubahan berada dalam transaksi yang sama dengan mekanisme lock booking. Menonaktifkan paket hanya menghentikan pemesanan baru; tidak membatalkan pesanan lama. Tidak ada hard delete paket/booking/payment melalui API MVP.

## 12. Tiket digital dan check-in

### 12.1 GET /bookings/:id/ticket

Pemilik saja. Jika belum ada tiket atau status tidak `berhasil/selesai`, respons 409 `TICKET_NOT_AVAILABLE`.

```json
{
  "data": {
    "ticket_id": "84a6d546-c423-4498-a789-8ac10038ece2",
    "booking_id": "a7327310-4ebd-43b2-b96c-d83fe14d0919",
    "kode_pesanan": "NL-20261128-0001",
    "kode_qr": "<token-acak-base64url-32-byte>",
    "status": "berhasil",
    "nama_paket": "Paket Agrowisata",
    "nama_pemesan": "Ajeng Sumawi",
    "tanggal_kunjungan": "2026-12-05",
    "waktu_mulai": "08:00",
    "durasi_label": "4 jam",
    "peserta": [{ "tipe_peserta": "dewasa", "jumlah": 2 }, { "tipe_peserta": "anak", "jumlah": 1 }],
    "total_peserta": 3,
    "total_dibayar": 400000,
    "currency": "IDR",
    "meeting_point": null,
    "meeting_point_updated_at": null,
    "terbit_at": "2026-11-28T00:15:00.000Z",
    "digunakan_at": null,
    "completion_reason": null,
    "can_check_in": false
  },
  "request_id": "<uuid>"
}
```

Flutter merender QR dari `kode_qr`; API tidak wajib membuat gambar QR. Token tidak diletakkan dalam URL publik, log, atau analytics. Database menyimpan token QR privat agar dapat ditampilkan kembali dan dijaga aksesnya seperti tiket. Token QR bukan token autentikasi dan hanya dapat dipakai pada endpoint scan admin.

### 12.2 POST /admin/tickets/scan

Body `{ "kode_qr": "<token>" }`, maksimum 256 karakter; jangan menerima kode pesanan sebagai pengganti. Setelah auth, lakukan lookup token terparameterisasi, cek tanggal Jakarta, status, dan `digunakan_at`. Conditional update dan perubahan booking dilakukan dalam satu transaksi.

200 memuat `ticket_id`, `kode_pesanan`, `nama_paket`, `nama_pemesan`, `tanggal_kunjungan`, `total_peserta`, `digunakan_at`, `status=selesai`. Scan kedua 409 `TICKET_USED`, termasuk scan paralel. Token tidak dikenal 404. Tanggal salah 409 `TICKET_DATE_INVALID`. Booking selesai otomatis tanpa scan tidak dianggap pernah hadir: kembalikan 409 `TICKET_NOT_VALID` dan pertahankan `digunakan_at=null`.

`completion_reason` bernilai `scan` atau `auto`; `selesai` sendiri tidak menjadi bukti kehadiran. Penghitungan pengunjung hadir harus memakai `tickets.digunakan_at`.

### 12.3 Kontak admin

`GET /contact/admin` mengembalikan `{ no_whatsapp: "+62...", whatsapp_url: "https://wa.me/62..." }`. Mobile membuka tautan; tidak ada pengiriman pesan otomatis. Nomor wajib berasal konfigurasi pengelola, bukan placeholder contoh.

## 13. Idempotensi dan konkurensi

| Operasi | Strategi |
| --- | --- |
| Buat profil lokal | UNIQUE issuer+subject; upsert atomik |
| Booking | Idempotency key per pengguna+route, hash payload kanonis, record dalam transaksi booking |
| Upload bukti | Key per pengguna+booking+route dan hash berkas; respons replay tidak menambah hitungan |
| Approve/reject | Status bersyarat dan pemeriksaan payment terbaru; natural idempotency keputusan yang sama |
| Scan | Conditional update `digunakan_at IS NULL` + status booking; satu pemenang |
| Edit paket | Version integer, increment atomik |
| Scheduler dan HTTP | Jalur transaksi sama; update bersyarat dan event hanya jika perubahan terjadi |

Key adalah string 8–128 karakter dari set huruf/angka/tanda aman, dibuat mobile untuk satu niat operasi. Scope menyertakan ID pengguna lokal dan route ternormalisasi. Header bukan alat otorisasi.

Key sama + hash sama mengembalikan **200 resource yang sama dengan state terkini**, `Idempotency-Replayed: true`, dan request ID baru. Pada respons booking awal status 201; mobile menerima keduanya. Key sama + payload berbeda: 409 `IDEMPOTENCY_CONFLICT`. Field finansial yang diabaikan dikeluarkan dari hash; jumlah peserta dan nomor kontak dinormalisasi sebelum hashing. Semua replay tetap memerlukan sesi dan ownership valid.

Simpan record minimum 7 hari. Client tidak memakai ulang key untuk transaksi baru; setelah 7 hari server tidak menjanjikan deduplikasi. Untuk respons booking yang hilang, mobile retry dengan key yang sama; jika booking sudah expired, kembalikan booking yang sama sebagai expired, bukan membuat baru. Niat booking baru memerlukan key baru.

`SQLITE_BUSY` setelah timeout menghasilkan 503 `SERVICE_UNAVAILABLE`. Retry write hanya aman dengan key atau operasi yang telah didefinisikan idempotent. Business API tidak memulai retry transaksi sebagian; rollback dahulu sebelum percobaan ulang yang terbatas.

## 14. Model data SQLite

### 14.1 Entitas dan tanggung jawab

| Tabel | Tanggung jawab |
| --- | --- |
| `app_users` | Pemetaan identitas eksternal, profil lokal, role, status lokal |
| `categories` | Referensi kategori |
| `media_assets` | Metadata gambar katalog; path privat internal |
| `packages` | Deskripsi, model harga, durasi, kuota, status, versi |
| `package_prices` | Harga per tipe peserta |
| `package_facilities` | Fasilitas terurut |
| `package_itineraries` | Kegiatan/jam/hari terurut |
| `package_images` | Relasi paket dan media |
| `meeting_points` | Titik kumpul terkini per paket |
| `booking_counters` | Counter kode pesanan per tanggal Jakarta |
| `bookings` | Inti pesanan, snapshot paket/rekening, harga total, state |
| `booking_details` | Snapshot pemesan, WhatsApp, catatan |
| `booking_participants` | Jumlah peserta, harga snapshot, subtotal |
| `payments` | Satu baris per unggah; nominal harapan, berkas, keputusan |
| `tickets` | Satu tiket per booking; token QR dan penggunaan |
| `booking_events` | Transisi status dan actor |
| `idempotency_keys` | Deduplikasi request write |
| `audit_logs` | Audit tindakan admin |

Semua relasi ke actor admin menunjuk profil lokal. Referensi ke Auth Service berupa identifier, bukan FK lintas database. Tabel migrasi dikelola migration runner.

### 14.2 ERD inti

```mermaid
erDiagram
    APP_USERS ||--o{ BOOKINGS : memiliki
    CATEGORIES ||--o{ PACKAGES : mengelompokkan
    PACKAGES ||--o{ BOOKINGS : dipesan
    PACKAGES ||--|{ PACKAGE_PRICES : memiliki
    BOOKINGS ||--|| BOOKING_DETAILS : memiliki
    BOOKINGS ||--|{ BOOKING_PARTICIPANTS : merinci
    BOOKINGS ||--o{ PAYMENTS : menerima
    BOOKINGS ||--o| TICKETS : menerbitkan
    BOOKINGS ||--o{ BOOKING_EVENTS : mencatat
```

### 14.3 DDL dasar implementasi

DDL berikut dapat dijalankan pada database kosong untuk membentuk struktur dasar. Validasi lintas tabel, tanggal kalender/zona waktu, safe integer, kesesuaian model harga, total agregat, kuota, dan transisi status tetap dijalankan service dalam transaksi. DDL bukan pengganti aturan bisnis tersebut.

```sql
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE app_users (
  id TEXT PRIMARY KEY,
  auth_issuer TEXT NOT NULL,
  auth_user_id TEXT NOT NULL,
  nama_lengkap TEXT,
  no_whatsapp TEXT,
  role TEXT NOT NULL DEFAULT 'wisatawan' CHECK (role IN ('wisatawan','admin')),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0,1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE (auth_issuer, auth_user_id)
);

CREATE TABLE categories (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL UNIQUE,
  urutan INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE media_assets (
  id TEXT PRIMARY KEY,
  storage_key TEXT NOT NULL UNIQUE,
  mime TEXT NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sha256 TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES app_users(id),
  created_at INTEGER NOT NULL
);

CREATE TABLE packages (
  id TEXT PRIMARY KEY,
  category_id TEXT NOT NULL REFERENCES categories(id),
  nama TEXT NOT NULL,
  ringkasan TEXT NOT NULL,
  deskripsi TEXT NOT NULL,
  pricing_model TEXT NOT NULL CHECK (pricing_model IN ('dewasa_anak','umum')),
  durasi_jam REAL,
  durasi_label TEXT NOT NULL,
  menginap INTEGER NOT NULL DEFAULT 0 CHECK (menginap IN (0,1)),
  jam_mulai TEXT NOT NULL,
  kuota_harian INTEGER NOT NULL CHECK (kuota_harian >= 1),
  rating_rata REAL CHECK (rating_rata IS NULL OR rating_rata BETWEEN 0 AND 5),
  is_aktif INTEGER NOT NULL DEFAULT 1 CHECK (is_aktif IN (0,1)),
  is_recommended INTEGER NOT NULL DEFAULT 0 CHECK (is_recommended IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (durasi_jam IS NULL OR durasi_jam > 0),
  CHECK (menginap = 1 OR durasi_jam IS NOT NULL)
);

CREATE TABLE package_prices (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL REFERENCES packages(id),
  tipe_peserta TEXT NOT NULL CHECK (tipe_peserta IN ('dewasa','anak','umum')),
  harga INTEGER NOT NULL CHECK (typeof(harga) = 'integer' AND harga >= 0),
  keterangan TEXT,
  UNIQUE (package_id, tipe_peserta)
);

CREATE TABLE package_facilities (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL REFERENCES packages(id),
  nama TEXT NOT NULL,
  urutan INTEGER NOT NULL,
  UNIQUE (package_id, urutan)
);

CREATE TABLE package_itineraries (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL REFERENCES packages(id),
  hari_ke INTEGER NOT NULL DEFAULT 1 CHECK (hari_ke >= 1),
  jam_mulai TEXT NOT NULL,
  jam_selesai TEXT NOT NULL,
  kegiatan TEXT NOT NULL,
  urutan INTEGER NOT NULL,
  UNIQUE (package_id, urutan)
);

CREATE TABLE package_images (
  package_id TEXT NOT NULL REFERENCES packages(id),
  media_id TEXT NOT NULL REFERENCES media_assets(id),
  urutan INTEGER NOT NULL,
  PRIMARY KEY (package_id, media_id),
  UNIQUE (package_id, urutan)
);

CREATE TABLE meeting_points (
  id TEXT PRIMARY KEY,
  package_id TEXT NOT NULL UNIQUE REFERENCES packages(id),
  nama TEXT,
  alamat TEXT,
  keterangan TEXT,
  updated_at INTEGER NOT NULL
);

CREATE TABLE booking_counters (
  local_date TEXT PRIMARY KEY,
  last_value INTEGER NOT NULL CHECK (last_value BETWEEN 1 AND 9999)
);

CREATE TABLE bookings (
  id TEXT PRIMARY KEY,
  kode_pesanan TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES app_users(id),
  package_id TEXT NOT NULL REFERENCES packages(id),
  nama_paket TEXT NOT NULL,
  ringkasan_paket TEXT NOT NULL,
  tanggal_kunjungan TEXT NOT NULL,
  waktu_mulai TEXT NOT NULL,
  durasi_label TEXT NOT NULL,
  durasi_jam REAL,
  menginap INTEGER NOT NULL CHECK (menginap IN (0,1)),
  total_peserta INTEGER NOT NULL CHECK (total_peserta > 0),
  subtotal_peserta INTEGER NOT NULL CHECK (typeof(subtotal_peserta) = 'integer' AND subtotal_peserta >= 0),
  biaya_layanan INTEGER NOT NULL DEFAULT 0 CHECK (typeof(biaya_layanan) = 'integer' AND biaya_layanan >= 0),
  total INTEGER NOT NULL CHECK (typeof(total) = 'integer' AND total >= 0),
  bank_tujuan TEXT NOT NULL,
  no_rekening_tujuan TEXT NOT NULL,
  rekening_atas_nama TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('menunggu_pembayaran','diproses','berhasil','selesai','kedaluwarsa')),
  expires_at INTEGER,
  jumlah_unggah INTEGER NOT NULL DEFAULT 0 CHECK (jumlah_unggah BETWEEN 0 AND 3),
  completion_reason TEXT CHECK (completion_reason IN ('scan','auto')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (total = subtotal_peserta + biaya_layanan),
  CHECK (status != 'menunggu_pembayaran' OR expires_at IS NOT NULL)
);

CREATE TABLE booking_details (
  booking_id TEXT PRIMARY KEY REFERENCES bookings(id),
  nama_pemesan TEXT NOT NULL,
  no_whatsapp TEXT NOT NULL,
  catatan TEXT
);

CREATE TABLE booking_participants (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  tipe_peserta TEXT NOT NULL CHECK (tipe_peserta IN ('dewasa','anak','umum')),
  jumlah INTEGER NOT NULL CHECK (typeof(jumlah) = 'integer' AND jumlah > 0),
  harga_satuan INTEGER NOT NULL CHECK (typeof(harga_satuan) = 'integer' AND harga_satuan >= 0),
  subtotal INTEGER NOT NULL CHECK (typeof(subtotal) = 'integer' AND subtotal >= 0),
  UNIQUE (booking_id, tipe_peserta),
  CHECK (subtotal = jumlah * harga_satuan)
);

CREATE TABLE payments (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  attempt_no INTEGER NOT NULL CHECK (attempt_no BETWEEN 1 AND 3),
  metode TEXT NOT NULL DEFAULT 'transfer_bank' CHECK (metode = 'transfer_bank'),
  nominal INTEGER NOT NULL CHECK (typeof(nominal) = 'integer' AND nominal >= 0),
  bukti_storage_key TEXT NOT NULL UNIQUE,
  bukti_mime TEXT NOT NULL CHECK (bukti_mime IN ('image/jpeg','image/png','application/pdf')),
  bukti_size INTEGER NOT NULL CHECK (bukti_size > 0 AND bukti_size <= 5242880),
  bukti_sha256 TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('menunggu_verifikasi','disetujui','ditolak')),
  alasan_penolakan TEXT,
  uploaded_at INTEGER NOT NULL,
  verified_by TEXT REFERENCES app_users(id),
  verified_at INTEGER,
  UNIQUE (booking_id, attempt_no),
  CHECK (status != 'ditolak' OR (alasan_penolakan IS NOT NULL AND length(alasan_penolakan) >= 5)),
  CHECK (status = 'menunggu_verifikasi' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL))
);

CREATE TABLE tickets (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL UNIQUE REFERENCES bookings(id),
  kode_qr TEXT NOT NULL UNIQUE,
  terbit_at INTEGER NOT NULL,
  digunakan_at INTEGER,
  digunakan_oleh TEXT REFERENCES app_users(id),
  CHECK ((digunakan_at IS NULL AND digunakan_oleh IS NULL) OR
         (digunakan_at IS NOT NULL AND digunakan_oleh IS NOT NULL))
);

CREATE TABLE booking_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id),
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT NOT NULL,
  actor_id TEXT REFERENCES app_users(id),
  payment_id TEXT REFERENCES payments(id),
  reason TEXT,
  request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE idempotency_keys (
  user_id TEXT NOT NULL REFERENCES app_users(id),
  route_scope TEXT NOT NULL,
  idem_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  resource_type TEXT NOT NULL CHECK (resource_type IN ('booking','payment')),
  resource_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, route_scope, idem_key)
);

CREATE TABLE audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES app_users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before_json TEXT,
  after_json TEXT,
  request_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_packages_category_active ON packages(category_id, is_aktif);
CREATE INDEX idx_bookings_user_created ON bookings(user_id, created_at DESC, id);
CREATE INDEX idx_bookings_quota ON bookings(package_id, tanggal_kunjungan, status);
CREATE INDEX idx_bookings_expiry ON bookings(status, expires_at);
CREATE INDEX idx_bookings_completion ON bookings(status, tanggal_kunjungan);
CREATE INDEX idx_payments_queue ON payments(status, uploaded_at, id);
CREATE INDEX idx_payments_booking ON payments(booking_id, status);
CREATE INDEX idx_booking_events_time ON booking_events(booking_id, created_at, id);
CREATE INDEX idx_idempotency_expiry ON idempotency_keys(expires_at);
CREATE INDEX idx_audit_target ON audit_logs(target_type, target_id, created_at);
CREATE UNIQUE INDEX uq_payment_pending ON payments(booking_id)
  WHERE status = 'menunggu_verifikasi';
CREATE UNIQUE INDEX uq_payment_approved ON payments(booking_id)
  WHERE status = 'disetujui';
```

Tidak ada cascade delete pada data transaksi agar penghapusan referensi tidak menghapus riwayat tanpa sengaja. `resource_id` idempotency bersifat polimorfik dan diperiksa service. Berkas bukti tidak disimpan sebagai blob SQLite. `audit_logs` memakai whitelist field: jangan menyalin token QR, identitas sensitif berlebihan, atau isi berkas ke audit JSON.

## 15. Error domain dan perilaku mobile

| HTTP | Code | Arti / tindakan mobile |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Tampilkan kesalahan field; jangan retry tanpa perubahan |
| 401 | `UNAUTHENTICATED` | Sesi tidak valid; kembali login |
| 401 | `ACCESS_TOKEN_EXPIRED` | Satu proses refresh bersama lalu retry request sekali |
| 403 | `ACCOUNT_DISABLED` | Hentikan akses, tampilkan akun dinonaktifkan |
| 403 | `FORBIDDEN` | Tidak memiliki role aplikasi yang diperlukan |
| 404 | `NOT_FOUND` | Objek tidak ada, nonaktif di katalog, atau bukan milik pengguna |
| 409 | `PROFILE_INCOMPLETE` | Lengkapi nama dan WhatsApp |
| 409 | `QUOTA_EXCEEDED` | Muat availability lagi, pilih tanggal/jumlah lain. Admin: juga dikembalikan saat kuota paket diturunkan di bawah reservasi aktif |
| 409 | `BOOKING_EXPIRED` | Buat pesanan baru; jangan upload ulang ke pesanan lama |
| 409 | `INVALID_STATE` | Muat state terbaru dan hentikan aksi lama |
| 409 | `UPLOAD_LIMIT_REACHED` | Hubungi admin; jangan kirim percobaan keempat |
| 409 | `TICKET_NOT_AVAILABLE` | Tiket belum diterbitkan |
| 409 | `TICKET_USED` | Tiket pernah dipindai |
| 409 | `TICKET_DATE_INVALID` | Tanggal check-in tidak sesuai |
| 409 | `TICKET_NOT_VALID` | Status tiket tidak mengizinkan check-in |
| 409 | `VISIT_DATE_PASSED` | Admin perlu menangani kasus lewat tanggal secara operasional |
| 409 | `IDEMPOTENCY_CONFLICT` | Key sudah dipakai untuk payload lain |
| 409 | `VERSION_CONFLICT` | Admin harus memuat ulang editor |
| 408 | `REQUEST_TIMEOUT` | Unggahan melebihi 30 detik; ulangi dengan koneksi lebih baik |
| 413 | `FILE_TOO_LARGE` / `PAYLOAD_TOO_LARGE` | Kurangi ukuran berkas/body |
| 415 | `UNSUPPORTED_FILE_TYPE` / `UNSUPPORTED_MEDIA_TYPE` | Pilih format yang didukung |
| 429 | `RATE_LIMITED` | Tunggu sesuai `Retry-After` |
| 503 | `AUTH_SERVICE_UNAVAILABLE` | Gangguan auth; simpan token lokal |
| 503 | `SERVICE_UNAVAILABLE` | Database tidak siap/sibuk atau dependency storage gagal |
| 503 | `PROOF_UNAVAILABLE` | Berkas bukti tidak tersedia; admin operasional memeriksa |
| 503 | `BOOKING_CODE_CAPACITY_REACHED` | Batas counter harian tercapai |
| 500 | `INTERNAL_ERROR` | Pesan umum dan request ID |

Error Google login, refresh, register, serta reset merupakan kontrak Auth Service dan tidak direimplementasikan Business API. Jangan mengubah timeout Auth Service menjadi 401 karena akan mengeluarkan pengguna secara keliru.

## 16. Integrasi layar mobile

Pemetaan berikut diturunkan dari PRD, **belum diverifikasi terhadap pixels lampiran ZIP**.

| Layar/alur | Layanan dan endpoint | Catatan integrasi |
| --- | --- | --- |
| 02 Selamat datang | Tidak ada | Pengantar lokal |
| 03 Masuk Google | Auth: `POST /auth/google` | Simpan tokens lalu ambil profil Business API |
| 03 Masuk email/HP | Auth: `/auth/login` usulan | Bergantung perluasan Auth Service |
| 04 Lengkapi informasi | Business: GET/PUT `/users/me` | Nama + WhatsApp; email read-only; tidak membuat password Google |
| 04A Lupa kata sandi | Auth: `/auth/forgot-password` usulan | Tidak ada handler password bisnis |
| 04B Ganti kata sandi | Auth: `/auth/reset-password` usulan | Dependent UI reset dan tautan email |
| 05 Beranda | Business: `/home`, `/categories` | Sapaan profil dan paket aktif |
| 06 Paket wisata | Business: `/packages?q=` | Pagination dan empty state |
| 07 Filter paket | Business: `/packages` dengan filter | Gunakan minimum harga per orang |
| 08 Detail paket | Business: `/packages/:id` | Tipe umum atau dewasa/anak |
| 09 Pemesanan | Business: availability + POST `/bookings` | Key stabil per niat; total resmi dari respons server |
| Instruksi transfer | Business: `/bookings/:id/payment` | Hanya transfer bank untuk MVP |
| Unggah bukti | Business: POST `/bookings/:id/payment-proof` | Upload sukses sudah mengubah state diproses |
| Cek status pembayaran | Business: GET `/bookings/:id` | State resmi; tidak mengubah status via tombol |
| Tiket/konfirmasi | Business: ticket + `/contact/admin` | QR dirender dari token privat |
| 14 Pesanan Saya | Business: `/bookings?tab=` | Tambahkan tab/filter semua untuk expired |
| 15 Profil | Business: `/users/me`; Auth: `/auth/logout` | Pisahkan profil aplikasi dan lifecycle sesi |
| Admin | Business: `/admin/*` | UI terpisah dari Figma wisatawan |

Nomor layar 10–13 dan label aktual perlu diperiksa di arsip; jangan menebak bahwa layar tersebut tersedia. Perubahan yang perlu dicocokkan: nomor kontak vs password pada Lengkapi informasi, opsi pembayaran non-MVP, pending tanpa bukti, expired tab, serta label tiket berhasil/selesai.

Client menyimpan refresh token di secure storage; access token di memori atau secure storage. Semua request paralel berbagi satu refresh yang sedang berjalan. Setelah 401 expiry, refresh satu kali dan ulangi request awal satu kali. Refresh yang responsnya hilang setelah rotasi tidak diulang membabi buta: ikuti referensi auth dan minta login ulang bila pasangan token baru tidak tersedia.

Countdown = `max(0, expires_at - estimated_server_now)` dengan offset dari `server_time`. Countdown lokal bukan dasar mengizinkan upload. Saat kembali dari background, muat state lagi. Tombol cek status menggunakan GET; polling bila diperlukan hanya saat layar aktif, awal 5 detik lalu backoff hingga 30 detik dan berhenti ketika state final/background. Angka polling ini keputusan teknis, bukan push notification.

Logout selalu membersihkan sesi lokal; bila server tidak terjangkau, jangan mengklaim sesi server sudah tercabut. Logout tidak membatalkan booking aktif. Login ulang ke identitas auth yang sama menemukan pesanan yang sama melalui pemetaan profil.

## 17. Scheduler dan rekonsiliasi

| Job | Frekuensi | Perilaku |
| --- | --- | --- |
| Expire pending | Setiap 60 detik + startup | Pending dengan `expires_at <= now` menjadi expired; tulis event sekali |
| Selesai otomatis | Harian 00:05 Jakarta + startup catch-up | Booking berhasil dengan tanggal kunjungan < hari ini Jakarta menjadi selesai auto |
| Cleanup idempotency | Harian | Hapus record lewat retensi 7 hari |
| Staging/orphan cleanup | Harian | Hapus staging/orphan tidak direferensikan lebih dari 24 jam; pastikan bukan upload aktif |
| Rekonsiliasi bukti | Harian | Deteksi referensi DB dengan berkas hilang; alert, tanpa approve/reject otomatis |
| Backup | Harian | Snapshot DB dan semua berkas yang direferensikannya; retensi 7 hari |

Job diproses per batch kecil agar tidak mengunci writer terlalu lama. Tidak boleh overlap job yang sama pada satu proses. Kegagalan dicatat dan dicoba pada siklus berikutnya; operasi idempotent berdasarkan kondisi status. Startup catch-up menangani downtime beberapa hari. Pembacaan booking dan proses mutasi tetap menegakkan expiry walaupun scheduler terlambat.

Untuk tampilan tiket sesudah hari kunjungan, service juga menyelaraskan completion sebelum merespons agar `can_check_in` konsisten. `selesai` tetap dihitung sebagai konsumsi kuota untuk tanggal historis, sesuai PRD.

## 18. Konfigurasi, keamanan, dan observabilitas

### 18.1 Konfigurasi Business API

| Variabel | Aturan/default |
| --- | --- |
| `NODE_ENV` | development/production |
| `PORT` | 3001, terpisah dari contoh auth 3000 |
| `DATABASE_PATH` | Volume privat `./data/nyahlembur.sqlite` |
| `UPLOAD_DIR` | Volume privat persisten `./data/uploads` |
| `MEDIA_DIR` | Volume katalog `./data/media` |
| `AUTH_BASE_URL` | Wajib; basis Auth Service tanpa suffix `/api/v1` |
| `AUTH_ISSUER_ID` | Wajib; identitas stabil authority pemetaan akun |
| `AUTH_TIMEOUT_MS` | 2000 |
| `BUSINESS_TIMEZONE` | Asia/Jakarta |
| `UPLOAD_MAX_BYTES` | 5242880 |
| `PAYMENT_WINDOW_MINUTES` | 30 |
| `MIN_BOOKING_LEAD_DAYS` | 1 |
| `MAX_PROOF_UPLOADS` | 3; constraint schema harus dimigrasi jika kebijakan berubah |
| `SERVICE_FEE_RUPIAH` | 0 untuk MVP |
| `PAYMENT_BANK_NAME` | Wajib, bank pengelola |
| `PAYMENT_ACCOUNT_NUMBER` | Wajib; string, pertahankan angka nol awal |
| `PAYMENT_ACCOUNT_HOLDER` | Wajib |
| `ADMIN_WHATSAPP` | Wajib; format internasional |
| `IDEMPOTENCY_RETENTION_DAYS` | 7 |
| `TRUST_PROXY` | Nonaktif kecuali konfigurasi proxy tepercaya eksplisit |
| `BACKUP_DIR` | Lokasi backup terpisah dari volume utama |
| `LOG_LEVEL` | info pada production |
| `DOCS_ENABLED` | `true`/`false`; default aktif kecuali `NODE_ENV=production` |

Catatan implementasi: `MAX_PROOF_UPLOADS` ditolak saat startup bila di atas 3 (batas DDL). `BUSINESS_TIMEZONE` diterima untuk dokumentasi, tetapi perhitungan tanggal bisnis memakai UTC+7 tetap (Asia/Jakarta tidak memakai DST); mengubah zona memerlukan perubahan kode. `PAYMENT_*` dan `ADMIN_WHATSAPP` wajib pada production dan boleh kosong pada development.

`GOOGLE_WEB_CLIENT_ID`, `JWT_SECRET`, JWT issuer/audience, refresh TTL, SMTP, dan reset URL hanya berada di Auth Service. Jangan menyalin seluruh `.env` auth ke Business API. `AUTH_ISSUER_ID` mengidentifikasi otoritas yang dikonfigurasi, bukan klaim JWT yang di-decode tanpa validasi. Salah mengubah authority dapat membuat pemetaan akun berbeda; perlakukan sebagai migrasi identitas, bukan tuning biasa.

Startup gagal bila konfigurasi wajib invalid, migrasi gagal, DB tidak dapat dibuka, atau folder data tidak writable. Gangguan Auth Service sesaat tidak mematikan startup katalog; route terlindungi fail-closed 503. Health dependency menandai kondisi terdegradasi untuk monitoring.

### 18.2 Kontrol keamanan

- HTTPS, Helmet, parameterized SQL, schema validation, request/body/stream timeout, dan error handler terpusat, mengikuti [Express Security](https://expressjs.com/en/advanced/best-practice-security/).
- Default usulan Business API: publik 120 request/menit/IP, terlindungi 120/menit/user, upload 10/menit/user, scan 120/menit/admin. Angka awal dituning berdasarkan pengukuran; upload tetap maksimum tiga tersimpan per booking. Rate limiter memory karena satu proses.
- Terapkan batas body dan rate limit perimeter sebelum memanggil auth untuk mengurangi amplifikasi request. IP berasal proxy yang dikonfigurasi, bukan header bebas.
- Seluruh query wisatawan menyertakan ownership; file proof memeriksa relasi nested resource.
- Token, password, token QR, Authorization, isi bukti, nama/WhatsApp/email tidak dicatat secara default. Gunakan redaction logger dan hindari logging raw request body.
- API tidak mengambil URL gambar dari client atau URL foto Google secara otomatis. Media berasal upload admin.
- Tidak menggunakan cookie auth; CORS bukan kontrol akses untuk native mobile. Client web admin yang dibuat kemudian harus memakai allowlist origin dan evaluasi penyimpanan token tersendiri.
- SQLite, backup, dan private upload di luar direktori publik; process user non-root dan izin minimum. Hak baca backup dibatasi sama dengan data utama.

### 18.3 Log, metrik, dan health

Log terstruktur: timestamp, request ID, route template, status HTTP, latensi, kode error, actor ID internal jika perlu, dan outcome transaksi. Retensi log pilot default 14 hari. Audit domain disimpan terpisah dari log operasional; kebijakan retensi data transaksi dan bukti harus ditetapkan pengelola, tidak dihapus otomatis oleh cleanup sementara.

Metrik minimum: p95 route baca, latensi Auth Service, auth error/timeout, SQLite busy, booking conflict kuota, booking expiry, umur antrean pembayaran, hasil approve/reject, kegagalan scan, upload rejected, kapasitas disk, dan hasil backup/restore.

`GET /health/live`: proses hidup. `GET /health/ready`: migrasi selesai, query DB ringan sukses, dan penyimpanan data siap; 503 bila tidak. Readiness tidak membuat panggilan Auth Service per probe agar katalog publik tetap dapat dilayani ketika auth terdegradasi; dependency auth dipantau terpisah dan endpoint terlindungi tetap gagal aman. Tidak memaparkan path, nomor rekening, secret, atau versi dependency rinci pada health publik.

## 19. Operasional database, migrasi, dan backup

Aktifkan `foreign_keys=ON` dan `busy_timeout=5000` pada setiap koneksi; `journal_mode=WAL` pada pembentukan database. Satu proses Business API, tanpa PM2 cluster/multi-worker. File DB/WAL/SHM berada pada disk lokal yang sama, bukan NFS. WAL tidak menghapus batas satu writer. Lihat [SQLite WAL](https://www.sqlite.org/wal.html).

Migrasi versioned dijalankan sebelum menerima traffic, dengan backup sebelum perubahan destruktif. Seed menggunakan identifier tetap dan upsert idempotent: empat kategori, contoh paket demonstrasi, serta harga contoh Agrowisata (dewasa 150.000, anak 100.000). Paket contoh dan kuota/jam dummy diberi penanda demo; angka selain contoh yang dinyatakan PRD tidak dianggap data operasional final. Akun admin diikat ke subject auth yang sah, bukan akun palsu dengan password default.

Untuk driver `bun:sqlite`, gunakan `VACUUM INTO` menuju file tujuan baru sebagai default snapshot konsisten; jangan mengasumsikan tersedianya method `.backup()` milik driver lain. Operasi ini dijalankan melalui subcommand backup executable di luar transaksi aktif, dengan path tujuan tervalidasi, lalu verifikasi integritas hasil. SQLite mendokumentasikan `VACUUM INTO` sebagai alternatif Online Backup API. Jangan menyalin `.sqlite` saja saat WAL aktif. Snapshot DB diambil dahulu; salin semua storage key yang dirujuk snapshot ke backup bersama manifest hash. File final bersifat immutable dan berkas transaksi tidak dihapus selama backup, sehingga snapshot tidak menunjuk file yang kemudian hilang. Arsip media katalog ikut dicadangkan. Tidak menambahkan CLI `sqlite3`, Python, atau package manager ke image produksi hanya untuk backup.

Restore: hentikan writer → pulihkan DB dan berkas dari satu backup set → periksa integrity/foreign keys → cocokkan manifest → jalankan smoke test katalog, booking historis, proof, dan tiket → baru buka traffic. Auth Service memiliki backup dan latihan restore sendiri; memulihkan business DB tidak memulihkan sesi auth. Target usulan pilot RPO 24 jam dan RTO 1 jam harus diukur, bukan diasumsikan tercapai.

## 20. Struktur kode dan tahapan implementasi

Struktur yang disarankan:

```text
src/
  app.ts
  main.ts
  server.ts
  cli/
    migrate.ts
    seed.ts
    backup.ts
    healthcheck.ts
    provision-admin.ts
  config/
  common/
    errors/
    http/
    validation/
    clock/
  integrations/
    auth-client.ts
  database/
    connection.ts
    migrations/
    migration-manifest.ts
    seeds/
  middleware/
    require-identity.ts
    require-role.ts
    request-id.ts
    error-handler.ts
  modules/
    profiles/
    catalog/
    media/
    availability/
    bookings/
    payments/
    tickets/
    admin/
    audit/
  jobs/
    expire-bookings.ts
    complete-bookings.ts
    reconcile-files.ts
    cleanup.ts
scripts/
  build-native.ts
  restore-check.ts
  release-check.ts
tests/
  integration/
  fixtures/
```

Route/controller menangani HTTP; service mengatur bisnis dan batas transaksi; repository SQL hanya mengakses data. Abstraksikan `Clock`, `AuthClient`, `FileStore`, dan generator token agar pengujian terkontrol. Tidak membuat modul `auth/login/password` dalam proyek Business API.

| Tahap | Hasil yang dapat ditinjau |
| --- | --- |
| 1 | Fondasi TypeScript, config, migration, health, auth adapter dan ownership |
| 2 | Profil aplikasi, katalog, media, filter, availability |
| 3 | Booking atomik, snapshot, kuota, counter, idempotency |
| 4 | Instruksi transfer, storage privat, upload, expiry |
| 5 | Admin queue, approve/reject, audit, tiket, scan |
| 6 | Jobs, backup/restore, kontrak mobile, uji integrasi dan beban |
| Dependensi paralel lintas tim | Perluasan Auth Service untuk password/email/HP/reset serta pemeriksaan Figma |

Status implementasi (revisi 1.2): tahap 1–6 selesai di repository ini. Perbedaan struktur terhadap saran awal: repository SQL ditulis di dalam file `*.service.ts` per modul (tanpa berkas repository terpisah); `jobs/jobs.ts` memuat seluruh job dan `jobs/scheduler.ts` penjadwalnya; backup/verifikasi ada di `database/backup.ts`; abstraksi `Clock`, `AuthClient`, dan `FileStore` ada dan dipakai pengujian. Modul `auth/login/password` tetap tidak ada.

| Tahap | Status | Bukti |
| --- | --- | --- |
| 1 Fondasi | Selesai | `tests/integration/foundation.test.ts` |
| 2 Profil, katalog, media, availability | Selesai | `catalog.test.ts` |
| 3 Booking, snapshot, kuota, idempotensi | Selesai | `bookings.test.ts` |
| 4 Instruksi transfer, upload, expiry | Selesai | `bookings.test.ts` |
| 5 Admin, approve/reject, tiket, scan | Selesai | `bookings.test.ts`, `catalog.test.ts` |
| 6 Jobs, backup/restore, kontrak mobile, uji | Selesai kecuali uji beban penuh | `ops.test.ts`, `scripts/bench-read.ts` |
| Paralel: Auth Service (password/email/HP/reset), pemeriksaan Figma | Belum | Dependensi lintas tim |

Deliverable yang ada: source, `bun.lockb`, versi Bun terpin (`.bun-version`, `packageManager`), migrasi dan seed yang dibundel statis, `.env.example`, `openapi.yaml` (divalidasi oleh test), Swagger UI, `http/nyaahlembur.http` (dicek test agar mencakup seluruh operasi OpenAPI), tests, Dockerfile multi-stage, `.dockerignore`, `scripts/release-check.ts` (checksum, laporan ukuran, SBOM CycloneDX sederhana), `scripts/restore-check.ts`, dan `README.md`. Panduan deployment ada di bagian 24 dan README.

## 21. Matriks penerimaan dan pengujian

Gunakan SQLite sementara per test suite, clock terkontrol dengan zona Jakarta, stub HTTP Auth Service sesuai kontrak, serta filesystem sementara. Pengujian harus memakai constraint/transaksi SQLite nyata untuk skenario kuota dan race; jangan hanya mock repository. Login Google nyata tetap diuji pada Auth Service dan perangkat development.

| ID | Skenario | Hasil wajib |
| --- | --- | --- |
| IT-01 | Token hilang/palsu, sesi dicabut, akun disabled | 401/403; tidak ada perubahan bisnis |
| IT-02 | Access token expired | Kode expiry diteruskan; mobile hanya satu refresh |
| IT-03 | Auth timeout/5xx/schema rusak | 503; token lokal tidak dihapus |
| IT-04 | Dua request pertama subject auth sama | Satu profil lokal, role wisatawan |
| IT-05 | Dua pengguna auth memiliki email sama | Profil dan pesanan terpisah |
| IT-06 | Update profil, lalu login Google ulang | Nama/WhatsApp pilihan pengguna tidak tertimpa |
| IT-07 | Profil belum lengkap membuat booking | 409 PROFILE_INCOMPLETE |
| IT-08 | Filter nama/kategori/harga/durasi | Hanya paket aktif sesuai filter, total pagination benar |
| IT-09 | Paket nonaktif dengan booking lama | Publik 404; snapshot booking tetap terbaca |
| IT-10 | Agrowisata 2 dewasa + 1 anak | Total 400000, satu booking/detail dan dua baris peserta |
| IT-11 | Harga/total client dipalsukan | Diabaikan; harga resmi server yang disimpan |
| IT-12 | Nol/negatif/pecahan/tipe peserta duplikat/tidak sesuai | 400; tidak ada booking parsial |
| IT-13 | H+1 di sekitar pergantian hari UTC/Jakarta | Keputusan mengikuti tanggal Jakarta |
| IT-14 | Dua pemesanan paralel memperebutkan kursi terakhir | Paling banyak satu berhasil; kuota tidak terlampaui |
| IT-15 | Insert detail atau peserta gagal | Seluruh booking, counter, event dan key rollback |
| IT-16 | Retry booking key sama; payload sama/berbeda | Resource sama / 409 conflict; kuota tidak terhitung dua kali |
| IT-17 | Harga/jam/durasi/rekening berubah setelah booking | Snapshot booking lama tetap sama |
| IT-18 | Upload valid | Payment pending, booking diproses, expiry NULL |
| IT-19 | Upload terlambat, termasuk selesai tepat deadline | 409 expired; berkas tidak direferensikan |
| IT-20 | File oversize, MIME palsu, ekstensi palsu, kosong | 413/415/400; state tidak berubah |
| IT-21 | Dua upload paralel / retry key sama | Maksimum satu payment pending dan satu kenaikan count |
| IT-22 | Kegagalan DB setelah file dipindah / proses crash | Tidak ada record rusak; cleanup menemukan orphan |
| IT-23 | Reject pertama lalu upload ulang | Alasan tersimpan, window 30 menit baru, attempt berikutnya |
| IT-24 | Reject ketiga dan percobaan upload keempat | Remaining 0; upload keempat 409; tidak ada tiket |
| IT-25 | Approve berhasil dan diulang | Tepat satu payment approved dan satu tiket |
| IT-26 | Approve bersamaan dengan reject | Satu keputusan konsisten; tidak ada tiket jika reject menang |
| IT-27 | Transaksi penerbitan tiket gagal | Payment dan booking tidak setengah disetujui |
| IT-28 | User A mengakses booking/proof/tiket user B | 404 untuk semua route nested |
| IT-29 | Wisatawan memanggil route admin / spoof role header | 403; audit dan data tidak berubah |
| IT-30 | Tiket diminta sebelum approve | 409 TICKET_NOT_AVAILABLE |
| IT-31 | Dua scan paralel pada tanggal kunjungan | Satu 200, satu TICKET_USED |
| IT-32 | Scan sebelum hari kunjungan / setelah auto selesai | Tanggal/status ditolak tanpa menandai hadir |
| IT-33 | Scheduler berhenti lalu startup catch-up | Expired/completion benar; event tidak terduplikasi |
| IT-34 | Penurunan kuota di bawah reservasi aktif | 409; paket tetap pada versi semula |
| IT-35 | Dua update admin dengan version sama | Satu sukses; yang kedua VERSION_CONFLICT |
| IT-36 | Restart backend | Data dan pemetaan identitas tetap ada; auth sesi tetap dikelola layanan terpisah |
| IT-37 | Backup dan restore | DB, relasi, bukti, media, tiket utuh; pemeriksaan manifest lolos |
| IT-38 | Pemeriksaan log dan response | Tidak ada token, kode QR mentah, path privat, atau data pengguna lain |
| IT-39 | Endpoint baca dengan 20 request bersamaan | Ukur target PRD p95 < 300 ms end-to-end, termasuk auth untuk route terlindungi |
| IT-40 | Login email/HP/reset | Uji pada Auth Service yang telah diperluas; tetap blocker penerimaan penuh bila belum tersedia |

### 21.1 Status pengujian otomatis

| ID | Status | Catatan |
| --- | --- | --- |
| IT-01 sampai IT-38 | Otomatis, lulus | Suite `tests/integration` (67 tes) memakai SQLite nyata, clock terkontrol, dan stub Auth Service. IT-02 hanya menguji penerusan kode expiry; satu-kali-refresh adalah tanggung jawab klien mobile. IT-22 (crash setelah file dipindah) diuji lewat cleanup orphan, bukan dengan menghentikan proses. IT-36 (restart) belum memiliki tes otomatis; persistensi data hanya terlihat pada smoke test container |
| IT-39 | Parsial | `bun run bench:read`: 20 request bersamaan di loopback. Contoh hasil pada Apple silicon, Bun 1.1.42, SQLite 3.51.0, Auth tiruan lokal: p95 sekitar 3 ms. Tidak mencakup jaringan nyata, Auth Service asli, atau dataset produksi, sehingga bukan bukti target p95 < 300 ms |
| IT-40 | Diblokir | Menunggu perluasan Auth Service |

Catat spesifikasi host, ukuran dataset, versi runtime/SQLite, latensi auth, route, rasio error, serta p50/p95/p99 untuk uji performa. Target p95 PRD bukan hasil pengukuran. Uji baca tidak membuktikan throughput upload atau kapasitas banyak writer.

## 22. Keputusan yang masih perlu ditutup

| Keputusan/dependensi | Dampak jika belum selesai | Default spesifikasi |
| --- | --- | --- |
| Pemeriksaan isi ZIP Figma | Label/field dan layar pembayaran belum terverifikasi langsung | Gunakan pemetaan PRD, tandai gap |
| Email/HP/password/reset di Auth Service | Cakupan auth penuh PRD aplikasi belum dapat diterima | Google memakai kontrak tersedia; alternatif merupakan dependensi eksplisit |
| Phone login vs kontak WhatsApp | Risiko dua sumber nomor dan perubahan identifier tanpa verifikasi | Kontak lokal terpisah dari identifier login |
| Rekening dan nomor admin asli | Instruksi pembayaran belum dapat dioperasikan | Konfigurasi wajib, tanpa rekening rekaan |
| Paket, kuota, jam mulai, meeting point nyata | Seed demo belum layak menjadi data produksi | Pengelola mengisi sebelum pilot |
| Penolakan ketiga / bukti terlambat / lewat tanggal | Tidak ada refund atau resolusi dana otomatis dalam MVP | Hubungi admin dan prosedur manual |
| Check-in dan menginap | Belum ada jam tutup atau inventori kamar per malam | Check-in tanggal mulai, kuota berdasarkan tanggal mulai |
| Retensi transaksi dan bukti | Cleanup permanen belum memiliki keputusan produk | Tidak hapus data transaksi otomatis |
| Swagger UI dari CDN | Halaman `/docs` bergantung pada unpkg.com; tidak berfungsi pada jaringan tertutup | Aktif hanya di non-production secara default; bundel aset lokal jika dibutuhkan di production |
| Digest image Bun dan distroless | Build release belum reproducible penuh | Default tag exact untuk development; CI wajib mengisi `BUN_BUILD_IMAGE` dan `APP_RUNTIME_IMAGE` dengan digest |

## 23. Referensi teknis resmi

- [Express — Production Security](https://expressjs.com/en/advanced/best-practice-security/): TLS, validasi, proteksi API, dan dependensi terpelihara.
- [SQLite — Transactions](https://www.sqlite.org/lang_transaction.html): transaksi tulis, `BEGIN IMMEDIATE`, dan kontensi.
- [SQLite — WAL](https://www.sqlite.org/wal.html): penyimpanan lokal, pembaca/penulis, dan batas WAL.
- [SQLite — Online Backup API](https://www.sqlite.org/backup.html): backup konsisten database aktif.
- [SQLite — VACUUM INTO](https://www.sqlite.org/lang_vacuum.html): snapshot yang dipakai rancangan `bun:sqlite` ini.
- [Bun — Single-file executable](https://bun.sh/docs/compiler/executables): executable mandiri dan target platform.
- [Bun — SQLite](https://bun.sh/docs/runtime/sqlite): driver bawaan dan transaksi.
- [Bun — Express](https://bun.sh/guides/ecosystem/express): menjalankan Express pada Bun.
- [Bun — Docker](https://bun.sh/guides/ecosystem/docker): image builder dan pola multi-stage.
- [Distroless — dokumentasi resmi](https://github.com/GoogleContainerTools/distroless): base image minimal dan entrypoint tanpa shell.

Referensi di atas diperiksa saat penyusunan. Nilai timeout, batas rate, struktur endpoint tambahan, role lokal, strategi validasi auth jarak jauh, idempotency retention, dan kebijakan scan merupakan keputusan teknis dokumen ini. Kontrak token/sesi mengikuti PRD auth yang diberikan pengguna; dokumen ini tidak mengklaim bahwa perluasan Auth Service sudah diimplementasikan.

## 24. Runtime Bun, executable mandiri, dan container ringan

### 24.1 Kontrak runtime produksi

| Aspek | Ketentuan revisi 1.1 |
| --- | --- |
| Runtime development | Bun menjalankan TypeScript langsung |
| Framework HTTP | Express; kompatibilitas middleware dibuktikan oleh test pada Bun |
| Driver database | `import { Database } from "bun:sqlite"` |
| Instalasi dependency | `bun install --frozen-lockfile` dengan versi Bun yang dipin |
| Test | `bun test`; typecheck terpisah dengan TypeScript |
| Artefak produksi | Satu executable yang membundel aplikasi dan runtime Bun |
| Server target | Linux amd64 atau Linux arm64; build terpisah per arsitektur |
| Runtime image | Distroless `cc-debian13:nonroot` dengan digest dipin pada release |
| Data writable | Database/WAL/SHM, uploads, media, serta backup pada volume persisten |
| Dependensi runtime eksternal | Library OS yang dibutuhkan executable dan CA certificates; tidak memasang Node.js/Bun CLI terpisah |

“Build native” pada spesifikasi ini berarti executable platform yang dapat dijalankan langsung, misalnya ELF Linux, tanpa instalasi interpreter/package manager terpisah. Jalur stabil yang ditetapkan adalah `bun build --compile`: JavaScript dan runtime disatukan; ini tidak menjanjikan seluruh kode bisnis menjadi machine code AOT. Mode AOT eksperimental tidak menjadi syarat release.

Build mandiri tidak otomatis menjadikan binary statically linked. Target Linux glibc dipasangkan dengan image glibc yang sesuai. Jangan mengganti image final menjadi `scratch`, distroless `static`, atau Alpine tanpa membuktikan loader/library dan target libc cocok. `cc` dipilih sebagai base awal yang menyediakan dependensi C/C++ dasar; pengurangan ke base lebih kecil hanya setelah pemeriksaan dependency dan smoke test binary final.

### 24.2 Driver, transaksi, dan aset build

```typescript
import { Database } from "bun:sqlite";

export function openDatabase(databasePath: string) {
  const db = new Database(databasePath, { create: true, strict: true });
  db.exec("PRAGMA foreign_keys = ON");
  db.exec("PRAGMA journal_mode = WAL");
  db.exec("PRAGMA busy_timeout = 5000");
  db.exec("PRAGMA synchronous = FULL");
  return db;
}
```

Database production dibuka dari `DATABASE_PATH` absolut pada volume, tidak di-embed ke executable. `synchronous=FULL` menjadi default konservatif untuk persistensi transaksi pembayaran; tuning ke NORMAL harus melalui pengukuran dan persetujuan risiko kehilangan commit saat listrik padam. Gunakan callback transaksi sinkron, misalnya `db.transaction(() => { /* pemeriksaan kuota dan write */ }).immediate()`. Callback tidak boleh `async`, mengandung `await`, atau menahan operasi jaringan/berkas.

Migrasi diimpor secara statis melalui manifest agar tetap tersedia sesudah bundling. Contoh pola:

```typescript
import initialSchema from "./migrations/001_initial.sql" with { type: "text" };

export const migrations = [
  { version: 1, name: "initial", sql: initialSchema },
];
```

Runner menyimpan versi dan checksum migrasi yang sudah diterapkan. Urutan migrasi eksplisit; jangan memindai direktori source memakai glob runtime setelah direktori tersebut tidak ikut image. Template/data seed yang dibutuhkan CLI juga harus memakai import statis atau dipaketkan eksplisit. DB produksi, bukti transfer, media pengguna, `.env`, private key, dan data pribadi tidak di-embed.

Pilih dependency yang dapat dibundle. Hindari dynamic require path yang tidak dapat dianalisis, `node-gyp`, binding `.node`, dan logger transport yang menjalankan file worker eksternal. Bila suatu dependency benar-benar membutuhkan berkas tambahan, daftar dan ukur berkas tersebut; jangan mengatasi kegagalan dengan menyalin seluruh `node_modules` ke image final.

### 24.3 Entrypoint dan subcommand operasional

`src/main.ts` adalah satu entrypoint dengan dispatch argumen berikut:

| Perintah executable | Fungsi | Ketentuan |
| --- | --- | --- |
| `nyahlembur serve` | Start HTTP dan scheduler | Validasi config, periksa versi migrasi, dengarkan `0.0.0.0:3001` |
| `nyahlembur migrate` | Migrasi versioned | One-shot sebelum service menerima traffic; exit nonzero bila gagal |
| `nyahlembur seed --demo` | Data demo yang eksplisit | Tidak otomatis menambahkan paket demo di produksi |
| `nyahlembur provision-admin ...` | Ikat role admin lokal | Operasional terotorisasi, audit; bukan route HTTP publik |
| `nyahlembur backup --output-dir ...` | Snapshot, salin berkas, manifest | `VACUUM INTO`, tujuan baru, hasil diverifikasi; folder backup terpisah |
| `nyahlembur healthcheck` | Probe `/api/v1/health/ready` lokal | Timeout maksimal 2 detik; exit 0 sehat, nonzero gagal |

Healthcheck hanya membaca konfigurasi host/port lokal dan melakukan HTTP probe; tidak membuka database baru atau mewajibkan validasi seluruh konfigurasi aplikasi. Karena seluruh subcommand ada dalam executable, image tidak membutuhkan `curl`, shell, `sqlite3`, `ts-node`, atau binary utilitas backup lain.

SIGTERM/SIGINT pada `serve`: hentikan scheduler, berhenti menerima request baru, beri batas penyelesaian request aktif maksimal 20 detik, tutup koneksi database, lalu exit. Entrypoint exec-form menjalankan binary langsung agar menerima signal dari container runtime. Jangan menjalankan PM2 atau daemon supervisor di dalam container.

### 24.4 Perintah build dan scripts

Status implementasi: Bun dipin **1.1.42**. Versi ini menulis `bun.lockb` dan tidak mengenal `--no-compile-autoload-dotenv`/`--no-compile-autoload-bunfig`, sehingga script build memakai `--env=disable` saja. Akibatnya binary mandiri dapat membaca `.env` atau `bunfig.toml` dari direktori kerjanya; image runtime tidak memiliki berkas tersebut dan konfigurasi hanya dari environment. Naikkan versi Bun lalu tambahkan kedua flag bila proyek ingin proteksi ini di luar container. Script yang ada di `package.json` juga mencakup `seed:demo`, `bench:read`, `restore-check`, dan `release-check`.

Contoh `package.json` bagian scripts; versi dependency dan `packageManager` harus diisi nilai exact yang telah diuji pada proyek implementasi:

```json
{
  "scripts": {
    "dev": "bun --watch src/main.ts serve",
    "typecheck": "tsc --noEmit",
    "test": "bun test",
    "build:native:linux-x64": "bun build ./src/main.ts --compile --target=bun-linux-x64 --minify --env=disable --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile ./dist/nyahlembur-linux-x64",
    "build:native:linux-arm64": "bun build ./src/main.ts --compile --target=bun-linux-arm64 --minify --env=disable --no-compile-autoload-dotenv --no-compile-autoload-bunfig --outfile ./dist/nyahlembur-linux-arm64"
  }
}
```

`bun run typecheck` harus lulus karena transpile/compile bukan pengganti typecheck. `--env=disable` mencegah inlining nilai konfigurasi environment build; environment deployment dibaca saat binary dijalankan. Secret tidak boleh diberikan melalui `--define` atau build argument. Flag autoload memerlukan versi Bun yang mendukungnya; pin versi tersebut dan fail build bila flag tidak dikenali. Jangan menghapus proteksi agar toolchain lama tampak berhasil.

`--minify` menjadi default. `--bytecode` atau optimisasi ukuran lain boleh ditambahkan setelah perbandingan ukuran, startup, dan uji seluruh subcommand. Jangan menganggap optimisasi startup meningkatkan TPS. Source map/debug symbol menjadi artefak CI privat bila diperlukan dan tidak disalin sebagai file terpisah ke image release.

Build Linux dari macOS tetap harus memilih `--target` Linux. Mengubah nama executable macOS menjadi nama Linux tidak mengganti platform. Cross-compilation tidak membuktikan executable dapat berjalan; uji target asli atau emulasi yang sesuai wajib.

### 24.5 Dockerfile multi-stage

Template berikut menjadi spesifikasi Dockerfile implementasi. `BUN_BUILD_IMAGE` wajib diisi image resmi Bun dengan versi exact dan digest yang telah diuji; `APP_RUNTIME_IMAGE` juga dipin digest pada release. Nama image final distroless di bawah adalah default rancangan yang harus di-resolve digest-nya oleh CI, bukan digest rekaan.

```dockerfile
# syntax=docker/dockerfile:1
ARG BUN_BUILD_IMAGE
ARG APP_RUNTIME_IMAGE=gcr.io/distroless/cc-debian13:nonroot

FROM ${BUN_BUILD_IMAGE} AS build
WORKDIR /src
COPY package.json bun.lockb ./
RUN bun install --frozen-lockfile
COPY tsconfig.json ./
COPY src ./src
COPY tests ./tests
RUN bun run typecheck
RUN bun test

ARG TARGETARCH
RUN mkdir -p /out
RUN case "$TARGETARCH" in \
      amd64) target=bun-linux-x64 ;; \
      arm64) target=bun-linux-arm64 ;; \
      *) echo "Unsupported target architecture" >&2; exit 1 ;; \
    esac; \
    bun build ./src/main.ts \
      --compile --target="$target" --minify --env=disable \
      --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
      --outfile /out/nyahlembur

RUN mkdir -p /runtime-data/db /runtime-data/uploads /runtime-data/media /runtime-backups

FROM ${APP_RUNTIME_IMAGE} AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    BUSINESS_TIMEZONE=Asia/Jakarta \
    DATABASE_PATH=/var/lib/nyahlembur/db/nyahlembur.sqlite \
    UPLOAD_DIR=/var/lib/nyahlembur/uploads \
    MEDIA_DIR=/var/lib/nyahlembur/media \
    BACKUP_DIR=/backups

COPY --from=build --chown=65532:65532 --chmod=0555 /out/nyahlembur /app/nyahlembur
COPY --from=build --chown=65532:65532 /runtime-data/ /var/lib/nyahlembur/
COPY --from=build --chown=65532:65532 /runtime-backups/ /backups/
USER 65532:65532
EXPOSE 3001
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD ["/app/nyahlembur", "healthcheck"]
ENTRYPOINT ["/app/nyahlembur"]
CMD ["serve"]
```

`NODE_ENV` tetap digunakan karena Express/dependency membacanya; ini bukan instalasi runtime Node.js. Builder memakai platform target BuildKit, sehingga test Bun berjalan untuk arsitektur target pada runner asli atau QEMU. Registry digest builder harus mendukung platform yang diminta; jangan memakai digest image amd64 untuk build arm64. Pilih image Bun glibc yang sesuai; image Alpine/musl bukan pasangan binary glibc.

Implementasi juga menyalin `openapi.yaml` (diimpor sebagai teks oleh `/docs`) dan `http/` (dibaca test kelengkapan REST client). `COPY tests` mengasumsikan seluruh test berada di direktori itu. Jika test/config/tooling implementasi membutuhkan berkas lain, tambahkan hanya ke builder. Tidak ada `COPY . .` pada runtime stage. Final stage hanya membawa binary dan direktori kosong milik user nonroot, ditambah library OS/CA pada base. Pemeriksaan linkage pada builder/debug image dan uji HTTPS menuju Auth Service di final image wajib untuk mendeteksi library atau CA yang kurang.

### 24.6 Build context dan menjalankan image

Contoh `.dockerignore`:

```text
.git
node_modules
dist
coverage
.env
.env.*
data
uploads
backups
*.sqlite
*.sqlite-*
*.db
*.db-*
*.log
.DS_Store
```

Jangan menaruh data riil di subfolder source lalu berharap pola ignore di atas menjadi satu-satunya kontrol. `.env.example` boleh disimpan di repository untuk dokumentasi; tidak diperlukan runtime image.

Contoh build satu platform, dengan kedua variabel image telah diisi referensi exact `tag@sha256:...` dari registry dan disimpan dalam konfigurasi release:

```sh
docker buildx build --platform linux/amd64 \
  --build-arg BUN_BUILD_IMAGE="$BUN_BUILD_IMAGE" \
  --build-arg APP_RUNTIME_IMAGE="$APP_RUNTIME_IMAGE" \
  --load -t nyaahlembur-api:release .
```

Untuk manifest multiarch gunakan `--platform linux/amd64,linux/arm64` dan push registry melalui pipeline yang terotorisasi; `--load` contoh satu platform tidak dianggap menghasilkan manifest multiarch.

Contoh penerapan setelah volume `nyaah-data` dan `nyaah-backups` disiapkan writable oleh UID/GID 65532. Bind mount juga harus diprovision izin host yang sesuai; image tidak melakukan `chmod 777` atau start sebagai root untuk memperbaikinya.

```sh
docker run --rm --env-file runtime.env \
  -v nyaah-data:/var/lib/nyahlembur \
  -v nyaah-backups:/backups \
  nyaahlembur-api:release migrate

docker run -d --name nyaahlembur-api \
  --env-file runtime.env \
  --read-only --cap-drop=ALL --security-opt=no-new-privileges:true \
  --tmpfs /tmp:rw,nosuid,nodev,size=64m,mode=1777 \
  --memory=512m --cpus=1 --stop-timeout=25 \
  -p 3001:3001 \
  -v nyaah-data:/var/lib/nyahlembur \
  -v nyaah-backups:/backups \
  nyaahlembur-api:release
```

`runtime.env` hanya contoh input lokal deployment, tidak di-commit atau dibake ke image. Pada production gunakan secret/config manager platform. Batas CPU/memori di atas titik awal pengukuran, bukan jaminan kapasitas. Staging proof berada di volume upload yang sama agar rename tetap atomik; `/tmp` tidak dipakai sebagai asal rename lintas filesystem. Folder backup pada volume terpisah masih harus disalin ke tujuan backup terpisah dari host/volume utama untuk memenuhi strategi pemulihan.

MVP tetap satu proses server penulis utama; subcommand migrasi tidak berjalan bersamaan dengan traffic startup. Subcommand backup dapat memakai koneksi tambahan, tetap mengikuti batas SQLite dan tidak menjalankan scheduler/server kedua. K8s/OCP memakai HTTP readiness/liveness probes; jangan bergantung hanya pada Docker HEALTHCHECK.

### 24.7 Anggaran ukuran dan release gate

Ringan dinilai dari artefak final dan pengukuran, bukan ukuran base image saja. Tetapkan batas awal **image final maksimal 180 MiB uncompressed per arsitektur**. Ini kriteria penerimaan baru, belum hasil build proyek ini. Laporkan juga ukuran transfer compressed registry, ukuran executable, RSS idle, RSS saat beban 20 request bersamaan, serta waktu startup. Jangan mencampur compressed dan uncompressed ketika membandingkan hasil.

Contoh gate ukuran untuk image satu platform yang sudah di-load:

```sh
image_bytes=$(docker image inspect nyaahlembur-api:release --format '{{.Size}}')
test "$image_bytes" -le 188743680
```

Jika batas gagal, release tidak lulus. Periksa dependency/duplikasi aset/debug artifact dan base yang dipakai; jangan mengubah ambang diam-diam atau menghapus CA/library yang memang dibutuhkan. Binary Bun menyertakan engine runtime, sehingga ukuran beberapa megabyte tidak dijanjikan.

| Gate | Bukti wajib pada pipeline implementasi |
| --- | --- |
| Toolchain repeatable | Bun exact version, image digest, lockfile, instalasi frozen, typecheck/test lulus |
| Executable mandiri | Berjalan di final image tanpa instalasi Bun/Node/npm dan tanpa `node_modules` |
| Platform | Binary ELF dan arsitektur sesuai manifest; smoke test masing-masing target |
| Dependency OS | Tidak ada shared library hilang; CA dan DNS/HTTPS Auth Service bekerja |
| DB dan assets | Migrasi dari DB kosong, restart volume, transaksi kuota, import SQL, backup/restore lulus dari executable |
| HTTP/middleware | Express, multipart, streaming proof, timeout, dan error handler lulus di runtime Bun dan binary |
| Nonroot/read-only | Menulis hanya volume writable; health tetap sukses dengan root filesystem read-only |
| Lifecycle | SIGTERM graceful, tidak ada transaksi rusak, liveness/readiness sesuai |
| Ukuran | Image per arsitektur <= 180 MiB uncompressed; report disimpan |
| Resource/performa | Ukur RSS dan latency pada limit deployment; target p95 lama tetap diuji |
| Isi image | Tidak ada source tree, test, credential, DB riil, package manager terpisah, atau dependency install tree |

Revisi ini mengubah spesifikasi, bukan source backend yang belum tersedia. Dockerfile dan perintah di atas merupakan kontrak implementasi yang harus dipenuhi. Build executable backend penuh, ukuran final image, dan benchmark belum dijalankan pada revisi dokumen ini; penerimaan deployment memerlukan bukti gate tersebut.
