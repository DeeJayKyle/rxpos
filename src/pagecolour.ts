// Every page has the colour of what it is about (the owner, 29 Dec 2026: "color coded pages and buttons depending on value
// and features"), the same colours as the dashboard's cards: selling blue, money out and banks green, expiry and checks
// red, staff yellow; stock teal, people violet, reports indigo, settings slate. The colours: styles/meaning.css.
const OF: Record<string, string> = {
  sell: '/pos /pos/wholesale /cashier /deliveries /shifts /proformas /prescriptions /scan /drug-info /quiz /sales',
  money: '/expenses /expense-categories /banks /bank-tx /loans /debtors /creditors /cash-book /payroll',
  check: '/expiry /stock-count /controlled /storage /returns',
  staff: '/users',
  stock: '/inventory /medicines /quick-edit /stock-card /formulations /add-stock /purchases /reorder /kits /shelves /labels /import /branches /transfers',
  people: '/customers /suppliers /insurers /loyalty /chat /messages /reminders /notes /calendar',
  report: '/reports /weekly /audit',
  set: '/settings /device /appearance /help',
};
const BY = Object.fromEntries(Object.entries(OF).flatMap(([k, list]) => list.split(' ').map((p) => [p, k])));
export const pageColour = (path: string) => BY[path] || 'home';

/** A figure's own colour: below nought is red, and a warning figure at nought is good news (green) */
export const figureLevel = (value: any, tone = '') => {
  const s = String(value ?? '');
  if (/^\s*([A-Z]{2,4}\s*)?[-−(]\s*[\d]/.test(s)) return 'bad';
  if (/\b(red|amber|alert)\b/.test(tone) && /^\D*0([.,]0+)?\s*%?$/.test(s)) return 'good';
  return undefined;
};
