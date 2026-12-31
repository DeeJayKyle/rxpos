// Get help: the questions counter staff ask most and a search over them (src/helpfaq.ts), with the answers that differ on
// Android in this app's own words. Pure, so the tests check every answer can be found.
import '../../../core/rules/js.dart';

typedef Faq = ({String id, String question, String answer});

const faq = <Faq>[
  (id: 'sell', question: 'How do I make a sale?', answer: 'Open Sell. Scan a barcode or type part of a name and tap the medicine. Choose how they pay, type what was handed over, and tap Charge. With a keyboard: F2 for retail, F3 for wholesale, Alt+1 to 9 for the way of paying, F9 to charge.'),
  (id: 'hold', question: 'How do I serve someone else in the middle of a sale?', answer: 'Tap Hold (Alt+H on a keyboard). Its tab stays above the sale; tap it to carry on. Held sales are kept even if the app is closed.'),
  (id: 'cashier-desk', question: 'How does the cashier desk work?', answer: 'Where it is switched on, the dispenser presses Send to cashier (F9) and gives the customer the token number. The cashier opens the token on the till or the Cashier Desk page and takes the payment. The dispenser then sees it PAID and hands the medicine over. A token not paid in time releases its stock and can be sent again.'),
  (id: 'momo', question: 'A Mobile Money payment is still waiting. What do I do?', answer: 'The customer must approve the request on their phone with their PIN. If nothing arrives, check the number and send it again, or take the payment by transaction ID (type the ID the customer receives).'),
  (id: 'refund', question: 'How do I refund a sale or take back part of it?', answer: 'Open Sales History, find the receipt and choose Refund. You can return only some of the medicines; they go back into the same batches.'),
  (id: 'receipt', question: 'The receipt does not print.', answer: 'Check the printer is on, has paper and is connected. In This Device & Updates, press Test print on the printer card. If the test prints, turn on "Print the receipt automatically after each sale" in Settings.'),
  (id: 'drawer', question: 'The cash drawer does not open.', answer: 'The drawer opens through the receipt printer: its cable must go into the printer\'s drawer port. On This Device & Updates, tick "Open the cash drawer on a cash sale" on the printer card, then press Open the drawer. If it stays shut, choose Pin 5.'),
  (id: 'offline', question: 'The internet is off. Can I keep selling?', answer: 'Yes. The app keeps the pharmacy on this device, keeps working offline and sends the sales up when the internet is back. Sync & storage shows how many changes are waiting.'),
  (id: 'sync', question: 'It says changes are waiting or not synced.', answer: 'Leave the app open with the internet on; changes go up within seconds. If the number does not go down, press Sync now in your account menu. Do not sign out while changes are waiting.'),
  (id: 'password', question: 'I forgot my password.', answer: 'On the sign-in page choose "Forgot password?" to get a code by email or SMS. Or ask your pharmacy\'s administrator to set a new one in Users & Roles.'),
  (id: 'stock', question: 'Stock on the shelf does not match RxPOS.', answer: 'Count it in Stock Count (one shelf or one medicine is enough). A manager reviews the shortages and extras and posts the count, and RxPOS then matches the shelf.'),
  (id: 'delivery', question: 'How do I receive a delivery?', answer: 'Open Add Stock. Pick the supplier, scan or search each medicine, then type the batch number, expiry and quantity, and the cost or the line total. Check the review, then save.'),
  (id: 'expiry', question: 'How do I see what is expiring?', answer: 'Open Expiry in the Stock menu. The dashboard also shows batches expiring soon. Sell them first, return them to the supplier, or write them off with a reason.'),
  (id: 'shift', question: 'How do I close my shift?', answer: 'Open Shifts & Cash-up, count the cash in the drawer and close. RxPOS shows the expected cash against what you counted, for each way of paying.'),
  (id: 'update', question: 'How do I update RxPOS?', answer: 'Install the new version over this one: Android asks you first, and your data stays. RxPOS Test never updates itself.'),
  (id: 'summary', question: 'How does the owner get the day\'s figures?', answer: 'In Settings, under the daily summary, add the owner\'s email and phone. Every evening at 9 the summary is emailed in full and sent by SMS in short. Preview it there to share it on WhatsApp.'),
  (id: 'statements', question: 'Where are the balance sheet and cash flow statement?', answer: 'Reports, then Money: Balance sheet (as at today) and Cash flow (for the dates you choose). Each report downloads as a PDF.'),
  (id: 'remote', question: 'How can support look at my screen?', answer: 'Install AnyDesk (the link is on this page), open it and send support the address it shows. Only accept a connection you asked for. RxPOS support never asks for your password.'),
  (id: 'privacy', question: 'Who reads my scans and questions?', answer: 'A computer, not a person. Scans, name suggestions, interaction checks and stock questions go to an outside AI service (Google, Anthropic or Cloudflare). It can be wrong, so check every line. What is sent is listed under Privacy on this page.'),
];

/// The questions that match [q] (every word, in the question or the answer), best first; all of them for an empty search
List<Faq> searchFaq(String q, [List<Faq> list = faq]) {
  final words = q.toLowerCase().split(RegExp(r'\s+')).where((w) => w.length > 1).toList();
  if (words.isEmpty) return list;
  int score(Faq f) => words.where(f.question.toLowerCase().contains).length;
  return stableSort(
      list.where((f) => words.every((w) => f.question.toLowerCase().contains(w) || f.answer.toLowerCase().contains(w))), (a, b) => score(b) - score(a));
}

/// The WhatsApp message to support: who is writing and from which version, never any patient or sales data
String supportMessage({String pharmacy = '', String user = '', String version = '', String extra = ''}) => [
      'Hello RxPOS support, this is ${user.isEmpty ? 'a member of staff' : user} at ${pharmacy.isEmpty ? 'our pharmacy' : pharmacy} (RxPOS $version).'.replaceFirst(' ()', ''),
      if (extra.isNotEmpty) extra,
    ].join(' ');

/// A phone number as wa.me and tel: links want it: 2567XXXXXXXX
String intlPhone(String p) {
  final d = p.replaceAll(RegExp(r'[^\d+]'), '').replaceFirst(RegExp(r'^\+'), '');
  return d.startsWith('0') ? '256${d.substring(1)}' : d;
}
