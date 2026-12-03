// Shared types for the app's TypeScript (3 Dec 2026). The pharmacy's data comes from forms, the device and the cloud,
// so the rules accept what they always accepted and turn it into numbers themselves (Number(x) || 0): these types say
// exactly that, so typing the code never changes what it does.

/** A value the rules read as a number: a number, the text of one (from a form), or nothing yet (read as 0) */
export type Num = number | string | null | undefined;

/** A stored record as the screens use it: an id and its fields */
export type Row = { id: string; [field: string]: any };

/** The pharmacy's settings, as stored (pharmacy-settings.js gives the fields their defaults) */
export type Settings = { [field: string]: any };

/** A sale line (cart or stored): the fields the rules read, and anything else it carries */
export type SaleLine = { price?: Num; qty?: Num; discount?: Num; taxCategory?: string; [field: string]: any };

/** One tender of a split payment */
export type Payment = { method?: string; type?: string; amount?: Num; bankId?: string | null; ref?: string; [field: string]: any };

/**
 * A sale as stored (a return of part of a sale is a sale with negative amounts and returnOf). Amounts are numbers, but
 * older records and imports may hold them as text: the rules read them with Number(), and `any` keeps the receipt and
 * report code that compares them directly exactly as it was.
 */
export type Sale = {
  id?: string; total?: any; subtotal?: any; discount?: any; tax?: any; taxRate?: any; paid?: any; tendered?: any;
  payment?: string; payments?: Payment[]; bankId?: string | null; returnOf?: string;
  items?: SaleLine[]; taxBreakdown?: VatRow[]; insurance?: { insurer?: string; [field: string]: any } | null;
  [field: string]: any;
};

/** One VAT row of a sale: per category, or one "not classified" row (category null) for sales before per-item VAT */
export type VatRow = { category: string | null; efris: string; rate: number | null; net: number; tax: number };

/** A medicine (product) as stored */
export type Product = { id: string; name?: string; taxCategory?: string; [field: string]: any };

/** The pharmacy in memory, as the store keeps it: each table a list of records (store.jsx) */
export type Db = { [table: string]: any };

/** A local day for a stored date (dates.js dayOf, or the cloud's Uganda-time equivalent) */
export type DayOf = (v: any) => string;

/** A batch of a medicine as the till and stock screens see it (qty: stock now, in stock units) */
export type Batch = { id: string; qty: number; batch?: string; expiry?: string; legacy?: boolean; productId?: string; cost?: Num; [field: string]: any };

/** A selling pack of a medicine (a strip, a box…): `size` stock units */
export type Pack = { name: string; size: Num; price?: Num | null; wholesale?: Num; [field: string]: any };
