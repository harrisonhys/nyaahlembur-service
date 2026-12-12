import { z } from "zod";
import { addDays, jakartaDate } from "../../common/clock/jakarta.ts";
import { immediate, recordEvent } from "../../common/db.ts";
import { AppError, notFound, validation } from "../../common/errors/app-error.ts";
import { canonicalHash, checkIdempotency, saveIdempotency } from "../../common/idempotency.ts";
import { dateSchema, parse, uuidSchema, whatsappSchema } from "../../common/validation/index.ts";
import { isValidDate } from "../../common/clock/jakarta.ts";
import type { Actor, Ctx } from "../../context.ts";
import { reservedCount } from "../availability/availability.service.ts";
import type { AppUser } from "../profiles/app-users.repo.ts";
import { isProfileComplete } from "../profiles/profiles.routes.ts";
import { expireInTx } from "./lifecycle.ts";

const MAX_PARTICIPANTS = 1000;

const createSchema = z.strictObject({
  package_id: uuidSchema,
  tanggal_kunjungan: dateSchema,
  peserta: z
    .array(
      z.object({
        tipe_peserta: z.enum(["dewasa", "anak", "umum"]),
        jumlah: z.number().int("Jumlah harus bilangan bulat.").min(0, "Jumlah tidak boleh negatif.").max(MAX_PARTICIPANTS),
        // field finansial dari client diabaikan
        harga_satuan: z.unknown().optional(),
        subtotal: z.unknown().optional(),
        harga: z.unknown().optional(),
      }).strict(),
    )
    .min(1, "Minimal satu peserta.")
    .max(3, "Maksimal 3 entri peserta."),
  nama_pemesan: z.string().trim().min(2, "Minimal 2 karakter.").max(100, "Maksimal 100 karakter."),
  no_whatsapp: whatsappSchema,
  catatan: z.string().trim().max(1000, "Maksimal 1000 karakter.").nullish(),
  harga: z.unknown().optional(),
  harga_satuan: z.unknown().optional(),
  subtotal: z.unknown().optional(),
  total: z.unknown().optional(),
});

interface PackageRow {
  id: string; nama: string; ringkasan: string; pricing_model: string; durasi_jam: number | null; durasi_label: string;
  menginap: number; jam_mulai: string; kuota_harian: number; is_aktif: number;
}

export function createBooking(ctx: Ctx, user: AppUser, rawBody: unknown, idemKey: string | null, requestId: string) {
  const body = parse(createSchema, rawBody);
  if (!isValidDate(body.tanggal_kunjungan)) {
    throw validation([{ field: "tanggal_kunjungan", reason: "Tanggal kalender tidak valid." }]);
  }
  const types = body.peserta.map((p) => p.tipe_peserta);
  if (new Set(types).size !== types.length) {
    throw validation([{ field: "peserta", reason: "Tipe peserta tidak boleh duplikat." }]);
  }
  const counts = body.peserta.filter((p) => p.jumlah > 0).map((p) => ({ tipe: p.tipe_peserta, jumlah: p.jumlah }));
  const totalPeserta = counts.reduce((s, c) => s + c.jumlah, 0);
  if (totalPeserta < 1) throw validation([{ field: "peserta", reason: "Minimal satu peserta." }]);
  if (totalPeserta > MAX_PARTICIPANTS) throw validation([{ field: "peserta", reason: "Jumlah peserta melebihi batas." }]);

  if (!isProfileComplete(user)) {
    throw new AppError(409, "PROFILE_INCOMPLETE", "Lengkapi nama dan nomor WhatsApp terlebih dahulu.");
  }

  const hash = canonicalHash({
    package_id: body.package_id,
    tanggal: body.tanggal_kunjungan,
    peserta: [...counts].sort((a, b) => (a.tipe < b.tipe ? -1 : 1)),
    nama: body.nama_pemesan,
    wa: body.no_whatsapp,
    catatan: body.catatan ?? null,
  });
  const scope = "POST /bookings";
  const { db, config } = ctx;

  return immediate(db, () => {
    if (idemKey) {
      const existing = checkIdempotency(db, user.id, scope, idemKey, hash, ctx.clock.now());
      if (existing) return { bookingId: existing, replayed: true };
    }
    const now = ctx.clock.now();
    const pkg = db.query<PackageRow, [string]>("SELECT * FROM packages WHERE id = ?").get(body.package_id);
    if (!pkg || pkg.is_aktif !== 1) throw notFound("Paket tidak ditemukan.");

    const prices = new Map(
      db.query<{ tipe_peserta: string; harga: number }, [string]>("SELECT tipe_peserta, harga FROM package_prices WHERE package_id = ?")
        .all(pkg.id).map((r) => [r.tipe_peserta, r.harga]),
    );
    for (const t of types) {
      if (!prices.has(t)) throw validation([{ field: "peserta", reason: `Tipe peserta "${t}" tidak tersedia untuk paket ini.` }]);
    }
    const minDate = addDays(jakartaDate(now), config.MIN_BOOKING_LEAD_DAYS);
    if (body.tanggal_kunjungan < minDate) {
      throw validation([{ field: "tanggal_kunjungan", reason: `Tanggal kunjungan minimal ${minDate}.` }]);
    }

    expireInTx(db, now, requestId, { packageId: pkg.id, date: body.tanggal_kunjungan });
    const used = reservedCount(db, pkg.id, body.tanggal_kunjungan, now);
    if (used + totalPeserta > pkg.kuota_harian) {
      throw new AppError(409, "QUOTA_EXCEEDED", "Kuota pada tanggal tersebut tidak mencukupi.");
    }

    const lines = counts.map((c) => {
      const harga = prices.get(c.tipe)!;
      const subtotal = c.jumlah * harga;
      if (!Number.isSafeInteger(subtotal)) throw validation([{ field: "peserta", reason: "Nilai transaksi terlalu besar." }]);
      return { ...c, harga, subtotal };
    });
    const subtotalPeserta = lines.reduce((s, l) => s + l.subtotal, 0);
    const biayaLayanan = config.SERVICE_FEE_RUPIAH;
    const total = subtotalPeserta + biayaLayanan;
    if (!Number.isSafeInteger(total)) throw validation([{ field: "peserta", reason: "Nilai transaksi terlalu besar." }]);

    const localDate = jakartaDate(now);
    const last = db.query<{ last_value: number }, [string]>("SELECT last_value FROM booking_counters WHERE local_date = ?").get(localDate)?.last_value ?? 0;
    if (last >= 9999) throw new AppError(503, "BOOKING_CODE_CAPACITY_REACHED", "Batas kode pesanan harian tercapai.");
    db.query(
      "INSERT INTO booking_counters (local_date, last_value) VALUES (?, 1) ON CONFLICT (local_date) DO UPDATE SET last_value = last_value + 1",
    ).run(localDate);
    const kode = `NL-${localDate.replaceAll("-", "")}-${String(last + 1).padStart(4, "0")}`;

    const id = crypto.randomUUID();
    const expiresAt = now + config.PAYMENT_WINDOW_MINUTES * 60;
    db.query(
      `INSERT INTO bookings (id, kode_pesanan, user_id, package_id, nama_paket, ringkasan_paket, tanggal_kunjungan, waktu_mulai,
         durasi_label, durasi_jam, menginap, total_peserta, subtotal_peserta, biaya_layanan, total,
         bank_tujuan, no_rekening_tujuan, rekening_atas_nama, status, expires_at, jumlah_unggah, version, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'menunggu_pembayaran',?,0,1,?,?)`,
    ).run(
      id, kode, user.id, pkg.id, pkg.nama, pkg.ringkasan, body.tanggal_kunjungan, pkg.jam_mulai,
      pkg.durasi_label, pkg.durasi_jam, pkg.menginap, totalPeserta, subtotalPeserta, biayaLayanan, total,
      config.PAYMENT_BANK_NAME, config.PAYMENT_ACCOUNT_NUMBER, config.PAYMENT_ACCOUNT_HOLDER, expiresAt, now, now,
    );
    db.query("INSERT INTO booking_details (booking_id, nama_pemesan, no_whatsapp, catatan) VALUES (?,?,?,?)")
      .run(id, body.nama_pemesan, body.no_whatsapp, body.catatan || null);
    for (const l of lines) {
      db.query("INSERT INTO booking_participants (id, booking_id, tipe_peserta, jumlah, harga_satuan, subtotal) VALUES (?,?,?,?,?,?)")
        .run(crypto.randomUUID(), id, l.tipe, l.jumlah, l.harga, l.subtotal);
    }
    recordEvent(db, { bookingId: id, type: "created", from: null, to: "menunggu_pembayaran", actorId: user.id, requestId, now });
    if (idemKey) {
      saveIdempotency(db, { userId: user.id, scope, key: idemKey, hash, type: "booking", resourceId: id, now, retentionDays: config.IDEMPOTENCY_RETENTION_DAYS });
    }
    return { bookingId: id, replayed: false };
  });
}

export const TAB_STATUSES: Record<string, string[] | null> = {
  menunggu_pembayaran: ["menunggu_pembayaran"],
  diproses: ["diproses"],
  selesai: ["berhasil", "selesai"],
  semua: null,
};

export type { Actor };
