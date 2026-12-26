// The one sale end date for every sale price: midnight on New Year's Eve, UK time (00:00 GMT on 1 Jan 2027).
// After it the full (was) price is shown and charged. account.html, trilogy-ring.html and the ring style pages
// keep a copy of this date; test/pricing.test.mjs checks they match.
export const SALE_ENDS_AT = "2027-01-01T00:00:00Z";
export const saleIsOn = (now = Date.now()) => new Date(now).getTime() < Date.parse(SALE_ENDS_AT);
