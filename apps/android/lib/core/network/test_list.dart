// The test pharmacies this build may use on the live cloud: TEST_PHARMACIES at build time, web addresses separated by
// commas. An empty list means no live sign-in at all. Each entry keeps the pharmacy's cloud ID from its first sign-in on
// this phone, so an address that later belongs to another pharmacy is noticed.
import 'dart:convert';

import 'package:drift/drift.dart' show Variable;

import '../database/app_database.dart';

const configuredTestPharmacies = String.fromEnvironment('TEST_PHARMACIES');

/// Where the cloud IDs are kept (kv): {"web-address": "cloud id"}.
const listedIdsKey = 'test-pharmacies';

/// "citycare, https://rxposug.com/other-one" → ['citycare', 'other-one']. What is not a web address is left out.
List<String> parseTestPharmacies(String raw) {
  final out = <String>{};
  for (final part in raw.split(',')) {
    final s = part.trim().toLowerCase().replaceFirst(RegExp(r'^(https?://)?(www\.)?rxposug\.com/'), '').replaceFirst(RegExp(r'[/#?].*$'), '');
    if (RegExp(r'^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$').hasMatch(s)) out.add(s);
  }
  return out.toList();
}

class TestList {
  const TestList(this.db, this.addresses);
  final AppDatabase db;
  final List<String> addresses;

  bool has(String? address) => addresses.contains((address ?? '').trim().toLowerCase());

  Future<Map<String, String>> _kv() async {
    final rows = await db.customSelect("SELECT k, v FROM kv WHERE k IN ('session', 'link', 'tenant', ?)", variables: [const Variable<String>(listedIdsKey)]).get();
    return {for (final r in rows) r.read<String>('k'): r.read<String>('v')};
  }

  static Map<String, Object?> _map(String? json) {
    try {
      return json == null ? const {} : (jsonDecode(json) as Map).cast<String, Object?>();
    } catch (_) {
      return const {};
    }
  }

  /// After a sign-in: this address is that pharmacy.
  Future<void> keep(String address, String tenant) async {
    final ids = _map((await _kv())[listedIdsKey]);
    await db.customStatement('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', [listedIdsKey, jsonEncode({...ids, address: tenant})]);
  }

  /// The cloud ID of the pharmacy on this phone, when it is one this build may use; otherwise why it is not.
  Future<({String? tenant, String? why})> held() async {
    final kv = await _kv(), link = _map(kv['session'] ?? kv['link']);
    final tenant = '${link['tenant'] ?? ''}', address = '${link['slug'] ?? ''}';
    if (tenant.isEmpty) return (tenant: null, why: 'Sign in to a test pharmacy first.');
    if (!has(address)) return (tenant: null, why: 'The pharmacy on this phone is not on this test build\'s list, so nothing is sent. Everything stays on this phone.');
    if (_map(kv[listedIdsKey])[address] != tenant || kv['tenant'] != tenant) {
      return (tenant: null, why: 'The pharmacy on this phone does not match this test build\'s list, so nothing is sent. Sign in with your password again.');
    }
    return (tenant: tenant, why: null);
  }
}
