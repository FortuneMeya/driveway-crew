// Change these to fit your business. Money is in cents. The server is the only source of prices.
export const BUSINESS = "Driveway Crew";
export const SERVICES = {
  bins:  { name: "Trash bin cleaning (2 bins)", price: 3000, deposit: 1000 },
  wash:  { name: "Driveway car wash",           price: 4000, deposit: 1000 },
  yard:  { name: "Yard cleanup (1 hour)",       price: 5000, deposit: 1500 }
};
export const HOLD_MINUTES = 35;   // how long an unpaid slot is reserved
export const CANCEL_HOURS = 24;   // free cancellation up to this long before
