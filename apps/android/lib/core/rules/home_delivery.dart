// Home deliveries, ported from src/homedelivery.ts: a sale taken to the customer. The stock and the sale are the till's, as
// always: nothing here moves stock. Money is recorded once, by a fixed id, so two devices pressing at the same time count it once.
import 'insurance.dart';
import 'js.dart';

const deliveryToSend = 'To send', deliveryOut = 'On the way', deliveryDone = 'Delivered', deliveryBack = 'Came back';
bool deliveriesOn(Rec? settings) => settings?['homeDeliveries'] == true;

double _n(Object? v) {
  final n = num0(v);
  return n > 0 ? n : 0;
}

bool isOpenDelivery(Rec? r) => r?['status'] == deliveryToSend || r?['status'] == deliveryOut;

/// What is still to be paid: the fee until someone says who has it, and the medicine's own balance.
double feeOwed(Rec? r) => r?['status'] != deliveryBack && !truthy(r?['feeTo']) ? _n(r?['fee']) : 0;
double saleOwed(Rec? r) => truthy(r?['collectedAt']) || r?['status'] == deliveryBack ? 0 : _n(r?['collect']);
String feeId(Rec r) => 'hd-fee-${r['id']}';
String payId(Rec r) => 'hd-pay-${r['id']}';

/// A delivery for this sale. What is left to collect is what the sale still owed when it was sent.
Rec deliveryOf(Rec sale, Rec form, {required String id, required String user, required String userId, required String branchId, required String at}) {
  String t(String k) => '${form[k] ?? ''}'.trim();
  final known = truthy(sale['customerId']) && sale['customerId'] != 'walk-in', note = t('note');
  return {
    'id': id, 'date': at, 'branchId': truthy(sale['branchId']) ? sale['branchId'] : branchId, 'saleId': sale['id'], 'saleNumber': sale['number'],
    'items': tidy(recs(sale['items']).fold(0.0, (a, i) => a + num0(i['qty']))), 'customerId': known ? sale['customerId'] : '', 'customerName': t('name'), 'phone': t('phone'), 'address': t('address'),
    'rider': t('rider'), 'riderPhone': t('riderPhone'), 'fee': tidy(_n(form['fee'])), 'collect': known ? tidy(jsRound(_n(clientOwes(sale)))) : 0,
    'note': note.length > 300 ? note.substring(0, 300) : note, 'status': deliveryToSend, 'by': user, 'byId': userId,
  };
}

/// What is wrong with the form, or ''.
String deliveryProblem(Rec form) => '${form['address'] ?? ''}'.trim().isEmpty
    ? 'Say where it is going'
    : '${form['phone'] ?? ''}'.trim().isEmpty
        ? 'Add a phone number the rider can call'
        : num0(form['fee']) < 0 ? 'A fee is 0 or more' : '';

/// The message for the rider.
String riderText(Rec r, String pharmacy, String Function(num) fmt) {
  final take = saleOwed(r) + feeOwed(r);
  return [
    '$pharmacy: delivery ${r['saleNumber'] ?? ''}'.trim(), 'To: ${truthy(r['customerName']) ? r['customerName'] : 'Customer'}, ${r['phone']}', 'Where: ${r['address']}',
    take > 0 ? 'Collect: ${fmt(tidy(take))}' : 'Already paid', if (truthy(r['note'])) 'Note: ${r['note']}',
  ].join('\n');
}
