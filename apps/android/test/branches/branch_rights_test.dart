// Who works where, several roles as one, and the check on every save that keeps a branch's records its own.
import 'package:drift/native.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rxpos/core/data/record_store.dart';
import 'package:rxpos/core/database/app_database.dart';
import 'package:rxpos/core/entities/people.dart';
import 'package:rxpos/core/rules/branch_rights.dart';
import 'package:rxpos/core/rules/permissions.dart';
import 'package:rxpos/core/rules/role_ideas.dart';

const branches = [{'id': 'main', 'name': 'Main'}, {'id': 'b2', 'name': 'Lake Road'}, {'id': 'b3', 'name': 'Market'}];
List<Object?> ids(List<Map<String, Object?>> l) => [for (final b in l) b['id']];

void main() {
  test('where a person may work', () {
    expect(ids(branchesFor({'role': 'admin', 'branchIds': ['b2']}, branches)), ['main', 'b2', 'b3']);
    expect(ids(branchesFor({'role': 'cashier', 'branchId': 'main'}, branches)), ['main', 'b2', 'b3'], reason: 'a home branch never kept anyone from another');
    expect(ids(branchesFor({'role': 'cashier', 'branchIds': ['b3', 'b2', 'gone']}, branches)), ['b2', 'b3']);
  });

  test('when the branch is asked after signing in, and which is offered first', () {
    const two = {'role': 'cashier', 'branchId': 'b3', 'branchIds': ['b2', 'b3']}, one = {'role': 'cashier', 'branchIds': ['b2']};
    expect(mustChooseBranch(two, branches, 'b2'), isTrue);
    expect(mustChooseBranch(one, branches, 'b2'), isFalse);
    expect(mustChooseBranch(one, branches, 'main'), isTrue, reason: 'the device is set to a branch that is not theirs');
    expect(mustChooseBranch(two, [branches.first], 'main'), isFalse);
    expect(suggestedBranch(two, branches, 'b2'), 'b2');
    expect(suggestedBranch(two, branches, 'main'), 'b3');
    expect(suggestedBranch(one, branches, 'main'), 'b2');
  });

  test('several roles: what any of them may do, and the widest discount', () {
    const ben = {'role': 'cashier', 'roles': ['store', 'admin', 'cashier']};
    expect(roleKey(ben), 'cashier+store', reason: 'administrator is never a second role');
    expect(roleKey({'role': 'admin', 'roles': ['cashier']}), 'admin');
    expect(roleKey({'role': 'cashier'}), 'cashier');
    const store = Role(id: 'store', name: 'Store', permissions: ['stock.receive'], raw: {'permsVersion': 5});
    const ten = Role(id: 'ten', name: 'Ten', permissions: ['pos.discount'], raw: {'permsVersion': 5, 'maxDiscount': 10});
    const twenty = Role(id: 'twenty', name: 'Twenty', permissions: ['pos.discount'], raw: {'permsVersion': 5, 'maxDiscount': 20});
    final can = permissionsOf([store], roleKey(ben));
    expect(can, containsAll(['pos.sell', 'pos.pay', 'stock.receive']));
    expect(can.contains('settings.manage'), isFalse);
    expect(maxDiscountOf([ten], 'cashier+ten'), 10, reason: 'the cashier may not discount, so has no say');
    expect(maxDiscountOf([ten, twenty], 'ten+twenty'), 20);
    expect(maxDiscountOf([ten], 'ten+pharmacist'), isNull);
    expect(maxDiscountOf([ten], 'ten'), 10);
  });

  test('the ready-made roles use real permissions only, and none may change settings or staff', () {
    for (final r in roleIdeas) {
      expect(allPermissions, containsAll(r.permissions), reason: r.id);
      expect(r.permissions.toSet().intersection({'settings.manage', 'data.reset', 'users.manage'}), isEmpty);
      expect(roleWords, contains(r.id));
    }
  });

  group('a save at another branch', () {
    late AppDatabase db;
    late RecordStore store;
    var here = 'main';
    setUp(() async {
      db = AppDatabase(NativeDatabase.memory());
      store = RecordStore(db);
      here = 'main';
      await store.update((d) {
        for (final b in branches) {
          d.put('branches', {...b});
        }
        d.put('sales', {'id': 's2', 'number': 'R2', 'branchId': 'b2', 'total': 100});
        d.put('sales', {'id': 's1', 'number': 'R1', 'total': 100});
      });
      await db.delete(db.outbox).go();
      store.who = () => (by: 'Ben', how: '', branch: here);
    });
    tearDown(() => db.close());
    final refused = throwsA(isA<StoreRefused>().having((e) => e.message, 'message', contains('belongs to Lake Road')));

    test('is refused whole, and nothing of it is saved or sent', () async {
      await expectLater(store.update((d) async {
        d.put('sales', {...(await store.get('sales', 's2'))!, 'status': 'refunded'});
        d.audit('Ben', 'Sale refunded', 'R2');
      }), refused);
      await expectLater(store.update((d) => d.move(productId: 'p1', qty: 2, type: 'Refund', branchId: 'b2')), refused);
      await expectLater(store.update((d) => d.del('sales', 's2')), refused);
      await expectLater(store.update((d) => d.put('sales', {'id': 's2', 'branchId': 'main'})), refused, reason: 'nor moved here');
      expect((await store.get('sales', 's2'))!['status'], isNull);
      expect(await db.select(db.outbox).get(), isEmpty);
    });

    test('is made after switching to it; a record without a branch is the main one\'s', () async {
      await store.update((d) => d.put('sales', {'id': 's1', 'total': 90}));
      here = 'b2';
      await store.update((d) async => d.put('sales', {...(await store.get('sales', 's2'))!, 'status': 'refunded'}));
      await expectLater(store.update((d) => d.put('sales', {'id': 's1', 'total': 80})), throwsA(isA<StoreRefused>()));
    });

    test('clients, medicines and staff are the whole pharmacy\'s; so is a change marked so', () async {
      await store.update((d) => d
        ..put('customers', {'id': 'c1', 'name': 'Tia', 'branchId': 'b2'})
        ..put('users', {'id': 'u1', 'name': 'Ann', 'branchId': 'b2'}));
      await store.update((d) {
        d.everyBranch = true;
        d.move(productId: 'p1', qty: 2, type: 'Merge', branchId: 'b2');
      });
      expect(await store.rows('movements'), hasLength(1));
    });

    test('a sale being made waits at the branch it was started at', () async {
      Future<String?> kept() async => (await (db.select(db.kv)..where((x) => x.k.equals('device:pos-sale-retail'))).getSingleOrNull())?.v;
      await db.into(db.kv).insert(KvCompanion.insert(k: 'device:pos-sale-retail', v: 'at main'));
      await store.keepForBranch(from: 'main', to: 'b2');
      expect(await kept(), isNull);
      await store.keepForBranch(from: 'b2', to: 'main');
      expect(await kept(), 'at main');
    });
  });
}
