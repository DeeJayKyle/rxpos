// Pictures and files from the pharmacy's cloud. A picture is fetched with the cloud client, so it passes the guard and is
// counted like every other request; a file opened in another app, or played, asks the guard first.
import 'dart:async' show scheduleMicrotask;
import 'dart:ui' as ui;

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/painting.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../sync/sync_engine.dart' show syncBase;
import 'dio_client.dart';

@immutable
class CloudPicture extends ImageProvider<CloudPicture> {
  const CloudPicture(this.url, this.fetch);
  final String url;
  final Future<Uint8List> Function(String url) fetch;

  @override
  Future<CloudPicture> obtainKey(ImageConfiguration configuration) => SynchronousFuture(this);

  @override
  ImageStreamCompleter loadImage(CloudPicture key, ImageDecoderCallback decode) => MultiFrameImageStreamCompleter(codec: _load(key, decode), scale: 1, debugLabel: key.url);

  Future<ui.Codec> _load(CloudPicture key, ImageDecoderCallback decode) async {
    try {
      return await decode(await ui.ImmutableBuffer.fromUint8List(await fetch(url)));
    } catch (_) {
      scheduleMicrotask(() => PaintingBinding.instance.imageCache.evict(key)); // asked for again the next time it is shown
      rethrow;
    }
  }

  @override
  bool operator ==(Object other) => other is CloudPicture && other.url == url;
  @override
  int get hashCode => url.hashCode;
}

bool _ours(Ref ref, Uri u) => u.host == Uri.parse(syncBase(ref.read(appConfigProvider).cloudUrl)).host;

/// The picture at an address: the pharmacy's cloud, or another site (a logo kept as a link).
final pictureProvider = Provider<ImageProvider Function(String url)>((ref) {
  Future<Uint8List> fetch(String url) async {
    final dio = _ours(ref, Uri.parse(url)) ? ref.read(dioProvider) : ref.read(outsideDioProvider);
    final r = await dio.get<Object?>(url, options: Options(responseType: ResponseType.bytes));
    return switch (r.data) { final Uint8List b => b, final List<int> b => Uint8List.fromList(b), _ => throw StateError('not a picture') };
  }

  return (url) => CloudPicture(url, fetch);
});

/// Before a cloud file is opened in another app or played by the phone: throws in plain words when this build may not.
final cloudFileProvider = Provider<Future<void> Function(String url)>((ref) => (url) async {
      final u = Uri.parse(url);
      if (!_ours(ref, u)) return;
      final why = await ref.read(cloudGuardProvider).refusal(u);
      if (why != null) throw StateError(why);
      ref.read(requestCounterProvider).count(u.path);
    });
