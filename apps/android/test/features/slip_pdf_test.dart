// The slip of a held sale and of a cashier token on a till roll: as long as its lines, never endless.
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/entities/draft.dart';
import 'package:rxpos/core/entities/settings.dart';
import 'package:rxpos/features/cashier_desk/presentation/desk_parts.dart' show tokenSlipPdf;
import 'package:rxpos/features/sales_pos/presentation/sale_slip.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  final cart = [for (var i = 0; i < 6; i++) {'id': 'm$i', 'name': 'Calmex Kintu ${i}00mg Tabs', 'qty': 2, 'price': 1500}];
  for (final width in [58, 80]) {
    test('$width mm', () async {
      final st = PharmacySettings.fromRecord({'name': 'Sample Pharmacy', 'currency': 'UGX', 'paperWidth': width});
      final held = String.fromCharCodes(await heldSlipPdf(Draft(id: 'draft-0001', startedAt: '2026-11-15T09:30:00.000Z', userName: 'Tia Sample', data: {'cart': cart}), st));
      final token = String.fromCharCodes(await tokenSlipPdf({'id': 't1', 'token': 12, 'sentAt': '2026-11-15T09:30:00.000Z', 'userName': 'Tia Sample', 'data': {'cart': cart}, 'total': 18000}, st));
      for (final pdf in [held, token]) {
        expect(pdf, startsWith('%PDF'));
        expect(pdf, isNot(contains('Infinity')));
        final box = RegExp(r'/MediaBox ?\[ ?0 0 ([\d.]+) ([\d.]+)').firstMatch(pdf)!;
        expect(double.parse(box[1]!), closeTo(width * 72 / 25.4, 3), reason: 'as wide as the paper');
        expect(double.parse(box[2]!), inInclusiveRange(150, 1500));
      }
    });
  }
}
