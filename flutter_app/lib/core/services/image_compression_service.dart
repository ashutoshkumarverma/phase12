import 'dart:io';
import 'package:flutter_image_compress/flutter_image_compress.dart';
import 'package:path_provider/path_provider.dart';
import '../config/app_config.dart';

class ImageCompressionService {
  const ImageCompressionService();

  /// Compresses an image before upload to optimize mobile bandwidth and memory.
  Future<File> compressForUpload(File sourceFile) async {
    final ext = sourceFile.path.toLowerCase();
    // Skip compression on PDFs or already tiny files (<180 KB)
    if (ext.endsWith('.pdf')) return sourceFile;
    final size = await sourceFile.length();
    if (size < 180 * 1024) return sourceFile;

    final tempDir = await getTemporaryDirectory();
    final targetPath =
        '${tempDir.path}/cmp_${DateTime.now().millisecondsSinceEpoch}.jpg';

    final result = await FlutterImageCompress.compressAndGetFile(
      sourceFile.absolute.path,
      targetPath,
      minWidth: AppConfig.maxImageDimension,
      minHeight: AppConfig.maxImageDimension,
      quality: AppConfig.imageCompressQuality,
      format: CompressFormat.jpeg,
    );

    if (result == null) return sourceFile;
    return File(result.path);
  }
}
