export interface ErrorDetail {
  field?: string;
  reason: string;
}

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: ErrorDetail[],
    public readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

export const unauthenticated = (code = "UNAUTHENTICATED", message = "Sesi tidak valid.") =>
  new AppError(401, code, message);
export const forbidden = (code = "FORBIDDEN", message = "Akses ditolak.") =>
  new AppError(403, code, message);
export const notFound = (message = "Data tidak ditemukan.") => new AppError(404, "NOT_FOUND", message);
export const validation = (details: ErrorDetail[], message = "Data belum valid.") =>
  new AppError(400, "VALIDATION_ERROR", message, details);
export const authUnavailable = () =>
  new AppError(503, "AUTH_SERVICE_UNAVAILABLE", "Layanan autentikasi sedang tidak tersedia.");
