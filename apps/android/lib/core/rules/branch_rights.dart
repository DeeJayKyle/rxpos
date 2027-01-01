// Who works at which branch. A person's record lists the branches they work at (`branchIds`); one saved before that has
// only a home branch (`branchId`), which is where they start but never kept them from another one. An administrator works
// at every branch. Seeing another branch is a right of its own ("See all branches"); changing anything there needs working
// there (RecordStore's check on every save).
import 'js.dart';
import 'stock.dart' show mainBranch;

/// The branch a record belongs to: the main one when it doesn't say.
String branchOf(Map<String, Object?> r) => truthy(r['branchId']) ? '${r['branchId']}' : mainBranch;

/// The branches an administrator ticked for [user] (only ones that still exist), or empty when none were.
List<String> tickedBranches(Rec? user, Iterable<Rec> branches) {
  final ids = {for (final b in branches) '${b['id']}'}, own = user?['branchIds'];
  return [if (own is List) for (final x in own) if (ids.contains('$x')) '$x'];
}

/// Where [user] may work, in the order of [branches].
List<Rec> branchesFor(Rec? user, Iterable<Rec> branches) {
  if (user == null || user['role'] == 'admin') return branches.toList();
  final own = tickedBranches(user, branches);
  return own.isEmpty ? branches.toList() : [for (final b in branches) if (own.contains('${b['id']}')) b];
}

/// Is there something to ask after signing in: more than one branch to work at, or a device set to one that isn't theirs?
bool mustChooseBranch(Rec? user, Iterable<Rec> branches, String device) {
  if (branches.length < 2) return false;
  final may = branchesFor(user, branches);
  return may.length > 1 || (may.isNotEmpty && '${may.first['id']}' != device);
}

/// The one offered first: this device's when they work there, else their home branch.
String suggestedBranch(Rec? user, Iterable<Rec> branches, String device) {
  final may = [for (final b in branchesFor(user, branches)) '${b['id']}'], home = '${user?['branchId'] ?? ''}';
  if (may.contains(device)) return device;
  return may.contains(home) ? home : may.firstOrNull ?? device;
}

/// The tables whose records belong to one branch: only someone working there saves them.
const branchTables = {
  'sales', 'movements', 'purchases', 'purchaseOrders', 'supplierReturns', 'stockCounts', 'countItems', 'shifts', 'cashMoves', 'dayCloses',
  'drafts', 'homeDeliveries', 'tempLogs', 'missedSales',
};
