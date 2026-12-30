import 'dart:math';

/// The wait after [failures] failures in a row: 2 s, 4 s, 8 s … up to 60 s, × a random 0.5 to 1.5 (src/sync.ts backoff, so
/// many devices coming back online at once do not all retry together).
Duration backoff(int failures, {Random? random}) {
  final base = min(60000, 1000 * pow(2, max(0, failures)).toInt());
  final jitter = 0.5 + (random ?? Random()).nextDouble();
  return Duration(milliseconds: (base * jitter).round());
}
