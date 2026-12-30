/// Questions about unusual figures: ported from src/entrychecks.ts. Nothing is refused; a person is asked once.
library;

import 'js.dart';

/// A cash sale to confirm when no cash amount was typed: at or above the pharmacy's amount (0 = never)
const largeCashFrom = 5000000;
bool largeCash(num total, Rec settings) {
  final set = settings['cashConfirmAbove'], line = num0(set ?? largeCashFrom);
  return line > 0 && total >= line;
}
