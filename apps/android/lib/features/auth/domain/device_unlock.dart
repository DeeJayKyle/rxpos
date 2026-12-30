// Signing in with the phone's own fingerprint or face check (Android's BiometricPrompt, FingerprintKey.kt). RxPOS never
// sees or keeps biometric data. A random unlock key is sealed by a key in the phone's Keystore that works only once per
// passed check and stops working for good when a fingerprint or face is added to the phone. The sealed key and a slow
// hash of it are kept with the device's offline verifiers.
//
// Rules (root docs/SIGN-IN-AND-UNLOCK.md):
// * Set up only after a password sign-in on this device, and only after typing the password again.
// * One person per device and pharmacy: a fingerprint cannot tell staff apart, so it cannot be shared.
// * Removed by: the person (password first), the account being disabled or removed (when the device next syncs), a key
//   that can no longer be used, and the 30-day offline limit asks for the password again.

/// What this device's system offers for unlocking.
enum UnlockKind { none, biometrics }

/// How the phone's check ended: passed, not passed (cancelled, wrong finger, locked), or its key is gone for good.
enum UnlockEnd { passed, notPassed, gone }

/// The phone's check together with its Keystore key. Tests use a fake.
abstract class UnlockDevice {
  /// What the phone can check here (none when no strong fingerprint or face is enrolled).
  Future<UnlockKind> kind();

  /// Ask for the check, then seal [secret] with a new key called [id]. Null when it was not passed.
  Future<String?> seal(String id, String reason, String secret);

  /// Ask for the check, then open what [seal] returned. Never throws.
  Future<({UnlockEnd end, String secret})> open(String id, String reason, String sealed);

  Future<void> delete(String id);
}

/// A word for the method, in the person's terms.
const unlockName = 'fingerprint or face unlock';

/// Nothing to check with.
class NoUnlockDevice implements UnlockDevice {
  const NoUnlockDevice();
  @override
  Future<UnlockKind> kind() async => UnlockKind.none;
  @override
  Future<String?> seal(String id, String reason, String secret) async => null;
  @override
  Future<({UnlockEnd end, String secret})> open(String id, String reason, String sealed) async => (end: UnlockEnd.notPassed, secret: '');
  @override
  Future<void> delete(String id) async {}
}
