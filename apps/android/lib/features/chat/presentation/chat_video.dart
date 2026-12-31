// A video in the chat plays where it is, as today (src/attach.tsx). It is fetched only when someone taps Play.
import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';
import 'package:video_player/video_player.dart';

import '../../../core/network/cloud_picture.dart' show cloudFileProvider;
import '../../../core/presentation/widgets.dart' show say;

class ChatVideo extends ConsumerStatefulWidget {
  const ChatVideo({super.key, required this.url, required this.name, required this.size, required this.openOutside});
  final String url, name, size;

  /// When this phone can't play it: another app may
  final VoidCallback openOutside;
  @override
  ConsumerState<ChatVideo> createState() => _ChatVideoState();
}

class _ChatVideoState extends ConsumerState<ChatVideo> {
  VideoPlayerController? _video;
  bool _starting = false, _failed = false;

  @override
  void dispose() {
    _video?.dispose();
    super.dispose();
  }

  Future<void> _start() async {
    final allowed = ref.read(cloudFileProvider);
    setState(() => _starting = true);
    VideoPlayerController? v;
    try {
      await allowed(widget.url);
      v = VideoPlayerController.networkUrl(Uri.parse(widget.url));
      await v.initialize().timeout(const Duration(seconds: 30));
      if (!mounted) {
        await v.dispose();
        return;
      }
      setState(() => _video = v);
      await v.play();
    } on StateError catch (e) {
      if (mounted) say(context, e.message);
    } catch (_) {
      unawaited(v?.dispose()); // one that never started never finishes closing
      if (mounted) setState(() => _failed = true);
    } finally {
      if (mounted) setState(() => _starting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), v = _video;
    if (v != null) {
      return SizedBox(
        width: 260,
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: ConstrainedBox(constraints: const BoxConstraints(maxHeight: 320), child: AspectRatio(aspectRatio: v.value.aspectRatio, child: VideoPlayer(v))),
          ),
          ValueListenableBuilder(
            valueListenable: v,
            builder: (_, s, _) => Row(children: [
              IconButton(tooltip: s.isPlaying ? 'Pause' : 'Play', onPressed: s.isPlaying ? v.pause : v.play, icon: Icon(s.isPlaying ? Icons.pause : Icons.play_arrow)),
              Expanded(child: VideoProgressIndicator(v, allowScrubbing: true, padding: const EdgeInsets.symmetric(vertical: 12), colors: VideoProgressColors(playedColor: t.colorScheme.tertiary))),
              const SizedBox(width: 8),
              Text('${s.position.inMinutes}:${(s.position.inSeconds % 60).toString().padLeft(2, '0')}', style: t.textTheme.labelSmall),
            ]),
          ),
        ]),
      );
    }
    return Row(mainAxisSize: MainAxisSize.min, children: [
      _starting
          ? const SizedBox.square(dimension: 48, child: Padding(padding: EdgeInsets.all(12), child: CircularProgressIndicator(strokeWidth: 2)))
          : IconButton(tooltip: _failed ? 'Open in another app' : 'Play', onPressed: _failed ? widget.openOutside : _start, icon: Icon(_failed ? Icons.open_in_new : Icons.play_circle_outline, size: 28)),
      Flexible(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(widget.name, style: const TextStyle(fontWeight: FontWeight.w700), overflow: TextOverflow.ellipsis),
          Text(_failed ? 'This phone can’t play it here' : widget.size, style: t.textTheme.labelSmall),
        ]),
      ),
    ]);
  }
}
