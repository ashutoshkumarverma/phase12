import 'dart:io';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import '../constants/api_endpoints.dart';
import '../network/api_client.dart';

class DocumentDownloadService {
  DocumentDownloadService(this._apiClient);

  final ApiClient _apiClient;

  /// Downloads the authenticated PDF binary to the device documents directory and opens it.
  Future<File> downloadAndOpenPdf({
    required String documentPublicId,
    required String filename,
  }) async {
    final bytes = await _apiClient.downloadBytes(
      ApiEndpoints.documentPdf(documentPublicId),
    );

    final dir = await getApplicationDocumentsDirectory();
    final safeName = filename.replaceAll(RegExp(r'[^A-Za-z0-9._-]'), '_');
    final targetFile = File('${dir.path}/$safeName');
    await targetFile.writeAsBytes(bytes, flush: true);
    await OpenFilex.open(targetFile.path);
    return targetFile;
  }
}
