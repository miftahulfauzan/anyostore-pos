Iterable<String> productCategoryNames(Map<String, dynamic> product) sync* {
  final primary = product['category_name']?.toString().trim() ?? '';
  if (primary.isNotEmpty) yield primary;
  final categories = product['categories'];
  if (categories is! List) return;
  final seen = {primary, ''};
  for (final category in categories.whereType<Map>()) {
    if ('${category['id']}' == '${product['category_id']}') continue;
    final name = category['name']?.toString().trim() ?? '';
    if (seen.add(name)) yield name;
  }
}
