import 'package:material_ui/material_ui.dart';

/// A list line with two figures at its end, one over the other. With large text (over 130%) there is no room for them
/// beside the words, so they go under them.
class TwoFigures extends StatelessWidget {
  const TwoFigures({super.key, this.leading, required this.title, required this.about, required this.figures});
  final Widget? leading;
  final String title, about;
  final List<Widget> figures;

  @override
  Widget build(BuildContext context) {
    final large = MediaQuery.textScalerOf(context).scale(100) > 130;
    return ListTile(
      dense: true,
      leading: leading,
      title: Text(title),
      subtitle: large ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [Text(about), Wrap(spacing: 12, children: figures)]) : Text(about),
      trailing: large ? null : Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.end, children: figures),
    );
  }
}
