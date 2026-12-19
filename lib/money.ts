export function fen(amount: number) {
  return Math.round((amount + Number.EPSILON) * 100)
}
export function netSale(price: number) {
  return Math.round((fen(price) * 99) / 100) / 100
}
export function netRent(price: number) {
  return Math.round((fen(price) * 80) / 100) / 100
}
export const RENT_DAYS = 24
export function beijing(ms = Date.now()) {
  return new Date(Number(ms) + 8 * 3600_000).toISOString().slice(0, 19).replace('T', ' ')
}
