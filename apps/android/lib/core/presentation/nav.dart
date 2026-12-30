// Every screen of the app in one list: its path, name, icon, shortcut key, the permission (and feature) it needs and
// the sidebar group it sits in. The sidebar, the shortcut keys and the router all read this list, as in the React app.
import 'package:material_ui/material_ui.dart';
import 'package:flutter/services.dart';

import '../rules/cashier_desk.dart' show deskOn;

class Screen {
  const Screen(this.path, this.label, this.icon, this.group, this.builder, {this.permission, this.feature, this.key});
  final String path, label, group;
  final IconData icon;
  /// one permission, or several any of which is enough ("a|b")
  final String? permission, feature;
  final LogicalKeyboardKey? key;
  /// builds the screen; [q] are the link's query values (e.g. /inventory?filter=low)
  final Widget Function(Map<String, String> q) builder;

  String get keyLabel => key == null ? '' : key!.keyLabel;
  bool allowed(Set<String> can, Map<String, bool> features) =>
      (permission == null || permission!.split('|').any(can.contains)) && (feature == null || features[feature] != false);
}

/// The features as the menu needs them: the cashier desk only where it is switched on, home deliveries only when the
/// pharmacy uses them (Settings, quick switches).
Map<String, bool> menuFeatures(Map<String, bool> features, Map<String, Object?> settings, String branch) =>
    {...features, 'cashierDesk': deskOn(features, settings, branch), 'homeDeliveries': settings['homeDeliveries'] == true};

/// The menu's headings, as today's app; the dashboard has none
const navGroups = ['', 'Sell', 'Stock', 'People', 'Money', 'Reports', 'Settings'];
