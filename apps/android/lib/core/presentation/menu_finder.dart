// The box to find a page at the top of a phone's menu (src/components/NavMenus.tsx MegaMenu, 1.56)
import 'package:material_ui/material_ui.dart';

import '../rules/page_info.dart';
import 'app_shell.dart' show sideColors;
import 'nav.dart';
import 'side_menu.dart' show MenuIcon;

/// The pages whose name or purpose has these words, the names first
List<Screen> findPages(List<Screen> pages, String words) {
  final q = words.trim().toLowerCase();
  if (q.isEmpty) return const [];
  bool named(Screen p) => p.label.toLowerCase().contains(q);
  final found = [for (final p in pages) if ('${p.label} ${pageInfo[p.path] ?? ''}'.toLowerCase().contains(q)) p];
  return [...found.where(named), ...found.where((p) => !named(p))];
}

class MenuFinder extends StatefulWidget {
  const MenuFinder({super.key, required this.screens, required this.onGo, required this.child, this.onBar});
  /// "Choose the buttons at the bottom" (1.62), on a phone
  final VoidCallback? onBar;
  final List<Screen> screens;
  final ValueChanged<String> onGo;
  /// the whole menu, shown while nothing is typed
  final Widget child;
  @override
  State<MenuFinder> createState() => _MenuFinderState();
}

class _MenuFinderState extends State<MenuFinder> {
  final _q = TextEditingController();
  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context), sc = sideColors(context), found = findPages(widget.screens, _q.text);
    final edge = OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide(color: sc.text.withValues(alpha: .4)));
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 0, 12, 4),
        child: TextField(
          key: const Key('find-page'),
          controller: _q,
          onChanged: (_) => setState(() {}),
          onSubmitted: (_) => found.isEmpty ? null : widget.onGo(found.first.path),
          textInputAction: TextInputAction.go,
          style: TextStyle(color: sc.text),
          cursorColor: sc.text,
          decoration: InputDecoration(
            hintText: 'Find a page', isDense: true, filled: false, hintStyle: TextStyle(color: sc.text),
            prefixIcon: Icon(Icons.search, color: sc.text),
            suffixIcon: _q.text.isEmpty ? null : IconButton(tooltip: 'Clear', icon: const Icon(Icons.close), onPressed: () => setState(_q.clear)),
            border: edge, enabledBorder: edge, focusedBorder: edge.copyWith(borderSide: BorderSide(color: sc.text, width: 2)),
          ),
        ),
      ),
      Expanded(
        child: _q.text.trim().isEmpty
            ? widget.child
            : ListView(key: const Key('found-pages'), padding: const EdgeInsets.symmetric(vertical: 4), children: [
                for (final p in found)
                  ListTile(
                    key: ValueKey('found-${p.path}'),
                    leading: MenuIcon(p.icon, path: p.path, size: 20, color: sc.text),
                    title: Text(p.label, style: TextStyle(color: sc.text, fontWeight: FontWeight.w600)),
                    subtitle: pageInfo[p.path] == null ? null : Text(pageInfo[p.path]!, style: t.textTheme.bodySmall?.copyWith(color: sc.text)),
                    onTap: () => widget.onGo(p.path),
                  ),
                if (found.isEmpty)
                  Padding(padding: const EdgeInsets.all(16), child: Text('No page is called that. To find a medicine or a client, use the search in the top bar.', style: TextStyle(color: sc.text))),
              ]),
      ),
      if (widget.onBar != null)
        Material(
          color: Colors.transparent,
          child: ListTile(
            key: const Key('choose-bar'),
            dense: true,
            leading: Icon(Icons.dock_outlined, color: sc.text, size: 20),
            title: Text('Choose the buttons at the bottom', style: TextStyle(color: sc.text, fontWeight: FontWeight.w600)),
            onTap: widget.onBar,
          ),
        ),
    ]);
  }
}
