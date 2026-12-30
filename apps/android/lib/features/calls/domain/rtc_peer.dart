// One side of a voice call (src/calls.jsx): the audio connection between two devices. The apps use WebRTC
// (data/webrtc_peer.dart); tests use a fake. Descriptions and candidates are plain maps in the browser's JSON shape
// ({type, sdp} / {candidate, sdpMid, sdpMLineIndex}), so a Flutter device and a React device can call each other.
abstract class RtcPeer {
  Future<Map<String, Object?>> createOffer({bool iceRestart = false});
  Future<Map<String, Object?>> createAnswer();
  Future<void> setRemote(Map<String, Object?> description);
  Future<void> addIce(Map<String, Object?> candidate);
  bool get hasRemote;
  /// The local description once the first candidates are in (at most [wait], like the React app's 700 ms).
  Future<Map<String, Object?>> gathered({Duration wait = const Duration(milliseconds: 700)});
  /// 'connected' | 'disconnected' | 'failed' | 'closed' (and the states before).
  Stream<String> get connectionState;
  Stream<Map<String, Object?>> get iceCandidates;
  void mute(bool on);
  /// A normal phone call has the sound: this call's microphone and voice wait, without hanging up.
  void hold(bool on);
  /// Where the sound can go now: 'earpiece' | 'speaker' | 'wired-headset' | 'bluetooth'.
  Future<List<String>> outputs();
  Future<void> choose(String output);
  /// A headset was connected or taken out.
  Stream<void> get outputsChanged;
  Future<void> close();
}

/// Makes a peer with the cloud's ICE servers, the microphone on (echo cancellation, noise suppression). Throws
/// [MicrophoneRefused] when the person doesn't allow the microphone.
typedef RtcPeerFactory = Future<RtcPeer> Function(List<Object?> iceServers);

class MicrophoneRefused implements Exception {
  const MicrophoneRefused();
}

/// The call's state on this device.
class CallState {
  const CallState({required this.id, required this.peerId, required this.peerName, required this.dir, required this.status, this.muted = false, this.startedAt, this.offer, this.weak = false,
      this.reason = '', this.offline = false, this.pushed = false, this.held = false, this.locked = false, this.output = '', this.outputs = const []});
  final String id, peerId, peerName;
  /// 'out' (this device called) or 'in'
  final String dir;
  /// calling | ringing | connecting | live | ended | declined | busy | no answer | missed | failed
  final String status;
  final bool muted, weak;
  final DateTime? startedAt;
  final Map<String, Object?>? offer;
  /// why it failed, in words staff can act on: the call then stays on screen until closed
  final String reason;
  /// the colleague is not on the live line; [pushed]: the cloud could wake their phone
  final bool offline, pushed;
  /// a normal phone call has the sound
  final bool held;
  /// answered on a locked phone: only the call shows, nothing else of the pharmacy
  final bool locked;
  final String output;
  final List<String> outputs;

  CallState copyWith({String? status, bool? muted, DateTime? startedAt, Map<String, Object?>? offer, bool? weak, String? reason, bool? offline, bool? pushed, bool? held, bool? locked, String? output, List<String>? outputs}) => CallState(
        id: id, peerId: peerId, peerName: peerName, dir: dir, status: status ?? this.status, muted: muted ?? this.muted,
        startedAt: startedAt ?? this.startedAt, offer: offer ?? this.offer, weak: weak ?? this.weak, reason: reason ?? this.reason, offline: offline ?? this.offline,
        pushed: pushed ?? this.pushed, held: held ?? this.held, locked: locked ?? this.locked, output: output ?? this.output, outputs: outputs ?? this.outputs,
      );

  bool get active => const {'calling', 'ringing', 'connecting', 'live'}.contains(status);
}

String fmtSecs(int secs) => '${secs ~/ 60}:${(secs % 60).toString().padLeft(2, '0')}';

/// Why a call didn't connect, in words staff can act on (src/calls.tsx failReason). [relay]: the cloud has a relay, which
/// phones on mobile data need.
String failReason({bool? relay, required bool started}) {
  if (started) return 'The call dropped: the network went away. Call back, or use WhatsApp or a normal phone call.';
  if (relay == false) return 'The call could not connect. Phones on mobile data (MTN, Airtel) need the call relay, which is not set up on this RxPOS cloud yet. Use WhatsApp or a normal phone call for now.';
  return 'The call could not connect on this network. Try again on Wi-Fi, or use WhatsApp or a normal phone call.';
}

const outputNames = {'earpiece': 'Phone', 'speaker': 'Speaker', 'wired-headset': 'Headset', 'bluetooth': 'Bluetooth'};

/// Where a call's sound starts: a headset when there is one, else at the ear, else the speaker (tablets).
String firstOutput(List<String> outputs) => const ['bluetooth', 'wired-headset', 'earpiece', 'speaker'].firstWhere(outputs.contains, orElse: () => '');

/// What the call screen says (src/calls.jsx label).
String callLabel(CallState c, int secs) => switch (c.status) {
      'calling' => 'Ringing…',
      'ringing' => 'Incoming call',
      'connecting' => 'Connecting…',
      'live' => c.held ? 'On hold: a phone call has the sound' : c.weak ? 'Reconnecting…' : fmtSecs(secs),
      'ended' => secs > 0 ? 'Call ended · ${fmtSecs(secs)}' : 'Call ended',
      'declined' => 'Busy right now',
      'busy' => 'On another call',
      'no answer' => 'No answer',
      'missed' => 'Missed call',
      'failed' => 'Call failed',
      _ => c.status,
    };

/// The private conversation of two people (the same id the chat uses).
String dmConv(String a, String b) => 'dm:${([a, b]..sort()).join(':')}';
