/// Where the RxPOS cloud lives. The Flutter app talks to the same cloud and the same sync protocol (v2) as the
/// existing React apps, so both can run side by side and no pharmacy data is migrated.
class AppConfig {
  const AppConfig({this.cloudUrl = configuredCloud});

  /// The live cloud. Whether this build may use it is decided in one place: core/network/cloud_guard.dart.
  static const defaultCloud = 'https://api.rxposug.com';

  /// The cloud this build talks to: the default, unless a build sets another (--dart-define=RXPOS_CLOUD=…, a
  /// local cloud for tests).
  static const configuredCloud = String.fromEnvironment('RXPOS_CLOUD', defaultValue: defaultCloud);

  final String cloudUrl;
}
