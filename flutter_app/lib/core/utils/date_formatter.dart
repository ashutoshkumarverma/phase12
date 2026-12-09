import 'package:intl/intl.dart';

class DateFormatter {
  DateFormatter._();

  static String formatDateTime(String? isoOrSqlite) {
    if (isoOrSqlite == null || isoOrSqlite.trim().isEmpty) return '-';
    final normalized =
        isoOrSqlite.contains('T') ? isoOrSqlite : '${isoOrSqlite.replaceFirst(' ', 'T')}Z';
    final parsed = DateTime.tryParse(normalized)?.toLocal();
    if (parsed == null) return isoOrSqlite;
    return DateFormat('dd MMM yyyy, hh:mm a').format(parsed);
  }

  static String formatDateShort(String? isoOrSqlite) {
    if (isoOrSqlite == null || isoOrSqlite.trim().isEmpty) return '-';
    final normalized =
        isoOrSqlite.contains('T') ? isoOrSqlite : '${isoOrSqlite.replaceFirst(' ', 'T')}Z';
    final parsed = DateTime.tryParse(normalized)?.toLocal();
    if (parsed == null) return isoOrSqlite;
    return DateFormat('dd MMM yyyy').format(parsed);
  }
}
