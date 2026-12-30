import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../entities/sale.dart';
import 'pharmacy_providers.dart';

/// The sales this device holds, read into [Sale]s once for every page that needs them; null while they load.
final saleListProvider = Provider<List<Sale>?>((ref) => ref.watch(tableProvider('sales')).value?.map(Sale.fromRecord).toList());
