// The database key in Android's Keystore: flutter_secure_storage encrypts it with a key that never leaves the phone's
// security hardware, in a store of its own.
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'vault.dart';

class PhoneKeys implements VaultKeys {
  const PhoneKeys();
  // resetOnError is on by default and would ERASE the key when Android can't read it once: then the data is lost for good
  static const _store = FlutterSecureStorage(aOptions: AndroidOptions(resetOnError: false, storageNamespace: 'rxpos_vault'));
  static const _name = 'database_key_v1';

  @override
  Future<String?> read() => _store.read(key: _name);
  @override
  Future<void> write(String key) => _store.write(key: _name, value: key);
}
