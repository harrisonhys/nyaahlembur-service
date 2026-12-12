/** Waktu dalam detik epoch. Diabstraksikan agar pengujian dapat mengontrol waktu. */
export interface Clock {
  now(): number;
}
export const systemClock: Clock = { now: () => Math.floor(Date.now() / 1000) };
