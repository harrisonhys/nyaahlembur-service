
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
