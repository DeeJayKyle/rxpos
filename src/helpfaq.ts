// Get help (29 Nov 2026, from the UgaPOS / POSCream review): the questions counter staff ask most, answered in RxPOS's
// own words, and a search over them. Pure (no React), so the tests check every answer can be found.

export const FAQ = [
  ['sell', 'How do I make a sale?', 'Press F2 for the retail till (F3 for wholesale). Scan a barcode or type part of a name and press Enter. Choose how they pay (Alt+1 to 9), type what was handed over, and press F9 to charge.'],
  ['hold', 'How do I serve someone else in the middle of a sale?', 'Press Alt+H to put the sale on hold. Its tab stays above the sale; tap it to carry on. Held sales are kept even if the app is closed.'],
  ['cashier-desk', 'How does the cashier desk work?', 'Where it is switched on, the dispenser presses Send to cashier (F9) and gives the customer the token number. The cashier opens the token on the till or the Cashier Desk page and takes the payment. The dispenser then sees it PAID and hands the medicine over. A token not paid in time releases its stock and can be sent again.'],
  ['momo', 'A Mobile Money payment is still waiting. What do I do?', 'The customer must approve the request on their phone with their PIN. If nothing arrives, check the number and send it again, or take the payment by transaction ID (type the ID the customer receives).'],
  ['refund', 'How do I refund a sale or take back part of it?', 'Open Sales History (F6), find the receipt and choose Refund. You can return only some of the medicines; they go back into the same batches.'],
  ['receipt', 'The receipt does not print.', 'Check the printer is on, has paper and is connected. In This Device & Updates, press Test print on the printer card. If the test prints, turn on "Print the receipt automatically after each sale" in Settings.'],
  ['drawer', 'The cash drawer does not open.', 'The drawer opens through the receipt printer: its cable must go into the printer\'s drawer port. On This Device & Updates, tick "Open the cash drawer on a cash sale" on the printer card, then press Open the drawer. If it stays shut, choose Pin 5.'],
  ['offline', 'The internet is off. Can I keep selling?', 'Yes, on the Windows and Android apps: they keep working offline and send the sales up when the internet is back. The bottom bar shows how many changes are waiting. The web version needs the internet.'],
  ['sync', 'It says changes are waiting or not synced.', 'Leave the app open with the internet on; changes go up within seconds. If the number does not go down, press Sync now in your account menu (or F5). Do not sign out while changes are waiting.'],
  ['password', 'I forgot my password.', 'On the sign-in page choose "Forgot password?" to get a code by email or SMS. Or ask your pharmacy\'s administrator to set a new one in Users & Roles.'],
  ['stock', 'Stock on the shelf does not match RxPOS.', 'Count it in Stock Count (one shelf or one medicine is enough). A manager reviews the shortages and extras and posts the count, and RxPOS then matches the shelf.'],
  ['delivery', 'How do I receive a delivery?', 'Press F4 (Add Stock). Pick the supplier, scan or search each medicine, then type the batch number, expiry and quantity, and the cost or the line total. Check the review, then save.'],
  ['expiry', 'How do I see what is expiring?', 'Open Expiry in the Stock menu. The dashboard also shows batches expiring soon. Sell them first, return them to the supplier, or write them off with a reason.'],
  ['shift', 'How do I close my shift?', 'Open Shifts & Cash-up, count the cash in the drawer and close. RxPOS shows the expected cash against what you counted, for each way of paying.'],
  ['update', 'How do I update RxPOS?', 'Open This Device & Updates and press "Update to the latest version". The apps also update by themselves, and go back to the last version if a new one fails to start.'],
  ['summary', 'How does the owner get the day\'s figures?', 'In Settings, under the daily summary, add the owner\'s email and phone. Every evening at 9 the summary is emailed in full and sent by SMS in short. Preview it there to share it on WhatsApp.'],
  ['statements', 'Where are the balance sheet and cash flow statement?', 'Reports, then Money: Balance sheet (as at today) and Cash flow (for the dates you choose). Each report downloads as a PDF.'],
  ['remote', 'How can support look at my screen?', 'Install AnyDesk (the link is on this page), open it and send support the 9-digit address it shows. Only accept a connection you asked for. RxPOS support never asks for your password.'],
  ['privacy', 'Who reads my scans and questions?', 'A computer, not a person. Scans, name suggestions, interaction checks and stock questions go to an outside AI service (Google, Anthropic or Cloudflare). It can be wrong, so check every line. What is sent is listed under Privacy on this page.'],
];

/** The questions that match [q] (every word, in the question or the answer), best first; all of them for an empty search */
export function searchFaq(q: any, list = FAQ) {
  const words = String(q || '').toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (!words.length) return list;
  return list
    .map((f) => { const qn = f[1].toLowerCase(), an = f[2].toLowerCase(); return { f, hit: words.every((w) => qn.includes(w) || an.includes(w)), score: words.filter((w) => qn.includes(w)).length }; })
    .filter((x) => x.hit).sort((a, b) => b.score - a.score).map((x) => x.f);
}

/** The WhatsApp message to support: who is writing and from which version, never any patient or sales data */
export const supportMessage = ({ pharmacy, user, version, extra = '' }: any) =>
  [`Hello RxPOS support, this is ${user || 'a member of staff'} at ${pharmacy || 'our pharmacy'} (RxPOS ${version || ''}).`.replace(' ()', ''), extra].filter(Boolean).join(' ');

/** A phone number as wa.me and tel: links want it: 2567XXXXXXXX */
export const intlPhone = (p: any) => { const d = String(p || '').replace(/[^\d+]/g, '').replace(/^\+/, ''); return d.startsWith('0') ? '256' + d.slice(1) : d; };
