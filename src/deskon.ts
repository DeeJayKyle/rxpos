// The few cashier desk facts every page needs (the rest, src/cashierdesk.ts, loads only when the desk is used).
const main = (b: any) => b || 'main';
/** When the desk was switched on at this branch (ISO time), or '' when it is off there */
export const deskSince = (settings: any, branchId: any): string => String(settings?.cashierDesk?.branches?.[main(branchId)] || '');
export const deskOn = (features: any, settings: any, branchId: any) => features?.cashierDesk === true && !!deskSince(settings, branchId);

/** Who sold it: the dispenser who sent it to the cashier, else whoever rang it up (staff figures, commission) */
export const soldBy = (sale: any): string => sale?.desk?.by || sale?.cashier || '';
