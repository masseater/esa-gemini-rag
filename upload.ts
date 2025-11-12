import pLimit from "p-limit";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import fg from "fast-glob";
import pino from "pino";
import mime from "mime-types";
import { createFileSearchStore, uploadToStore, waitForOperation } from "./gemini.js";

interface UploadedFile {
  name: string;
  uri: string;
  sha256Hash: string;
  uploadTime: string;
}

export interface UploadedFilesCache {
  storeName?: string;
  files: {
    [filePath: string]: {
      uri: string;
      sha256Hash: string;
      uploadTime: string;
    };
  };
}

export class FileUploader {
  private uploadedFilesCache: Map<string, UploadedFile> = new Map();
  private cacheFilePath: string = ".uploaded-files.json";
  private storeName: string = "";
  private logger = pino({
    transport: {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "HH:MM:ss",
        ignore: "pid,hostname",
      },
    },
  });

  /**
   * Load uploaded files cache from disk
   */
  private async loadUploadedFilesCache(): Promise<void> {
    try {
      const data = await fs.readFile(this.cacheFilePath, "utf-8");
      const cache: UploadedFilesCache = JSON.parse(data);

      if (cache.storeName) {
        this.storeName = cache.storeName;
      }

      for (const [filePath, fileInfo] of Object.entries(cache.files)) {
        this.uploadedFilesCache.set(filePath, {
          name: path.basename(filePath),
          uri: fileInfo.uri,
          sha256Hash: fileInfo.sha256Hash,
          uploadTime: fileInfo.uploadTime,
        });
      }
    } catch (error) {
      // Cache file doesn't exist or is invalid, start fresh
      await this.saveUploadedFilesCache();
    }
  }

  /**
   * Save uploaded files cache to disk
   */
  private async saveUploadedFilesCache(): Promise<void> {
    const cache: UploadedFilesCache = { files: {} };

    if (this.storeName) {
      cache.storeName = this.storeName;
    }

    for (const [filePath, fileInfo] of this.uploadedFilesCache.entries()) {
      cache.files[filePath] = {
        uri: fileInfo.uri,
        sha256Hash: fileInfo.sha256Hash,
        uploadTime: fileInfo.uploadTime,
      };
    }

    await fs.writeFile(this.cacheFilePath, JSON.stringify(cache, null, 2));
  }

  /**
   * Check if a file has been uploaded by comparing its hash
   */
  private async isFileUploaded(filePath: string): Promise<boolean> {
    const cachedFile = this.uploadedFilesCache.get(filePath);
    if (!cachedFile) {
      return false;
    }

    // Check if the file still exists and has the same hash
    try {
      const currentHash = await this.calculateSHA256(filePath);
      return currentHash === cachedFile.sha256Hash;
    } catch (error) {
      // File doesn't exist anymore
      return false;
    }
  }

  /**
   * Calculate SHA256 hash of a file
   */
  private async calculateSHA256(filePath: string): Promise<string> {
    const fileBuffer = await fs.readFile(filePath);
    const hash = crypto.createHash("sha256");
    hash.update(fileBuffer);
    return hash.digest("hex");
  }

  /**
   * Upload a file to a file search store
   */
  private async uploadFile(
    fileSearchStoreName: string,
    filePath: string
  ): Promise<UploadedFile> {
    const fileName = path.basename(filePath);

    // Check if file is already uploaded
    if (await this.isFileUploaded(filePath)) {
      this.logger.info(`⏭ Skipped (already uploaded): ${fileName}`);
      return this.uploadedFilesCache.get(filePath)!;
    }

    // Calculate hash
    const sha256Hash = await this.calculateSHA256(filePath);

    // Determine MIME type
    const mimeType = mime.lookup(filePath) || "text/plain";

    // Read file content as buffer
    const fileBuffer = await fs.readFile(filePath);

    // Upload to file search store
    const operation = await uploadToStore({
      file: fileBuffer,
      fileSearchStoreName,
      displayName: fileName,
      mimeType,
    });

    if (!operation) {
      throw new Error(`uploadToStore returned undefined for file: ${fileName}`);
    }

    // Wait for operation to complete
    const completedOperation = await waitForOperation(operation);

    if (completedOperation.error) {
      throw new Error(
        `Failed to upload file: ${JSON.stringify(completedOperation.error)}`
      );
    }

    // Get the uploaded file URI from the response
    const uploadedFile: UploadedFile = {
      name: fileName,
      uri: (completedOperation as any).response?.documentName || "",
      sha256Hash,
      uploadTime: new Date().toISOString(),
    };

    // Cache the uploaded file
    this.uploadedFilesCache.set(filePath, uploadedFile);

    this.logger.info(`✓ Uploaded: ${fileName}`);
    return uploadedFile;
  }

  /**
   * Get all files in a directory recursively
   */
  private async getAllFiles(dirPath: string): Promise<string[]> {
    const pattern = path.join(dirPath, "**/*");
    const files = await fg(pattern, {
      onlyFiles: true,
      dot: false,
      absolute: true,
    });
    return files;
  }

  /**
   * Upload all files from a directory to a file search store with parallel processing
   */
  async uploadDirectory(dirPath: string): Promise<void> {
    const concurrency = 5;
    const absolutePath = path.resolve(dirPath);

    await this.loadUploadedFilesCache();

    const displayName = `esa-rag-${Date.now()}`;
    const store = await createFileSearchStore(displayName);
    this.storeName = store.name;
    this.logger.info(`Created store: ${store.name}`);

    const files = await this.getAllFiles(absolutePath);
    this.logger.info(`Found ${files.length} files`);

    // Setup parallel processing with p-limit
    const limit = pLimit(concurrency);
    let uploadedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    const uploadTasks = files.map((filePath) =>
      limit(async () => {
        try {
          // Check if already uploaded
          if (await this.isFileUploaded(filePath)) {
            skippedCount++;
            return;
          }

          // Upload file
          await this.uploadFile(store.name, filePath);

          uploadedCount++;
        } catch (error) {
          failedCount++;
          const errorMessage = error instanceof Error ? error.message : String(error);
          this.logger.error(
            `✗ Failed to upload ${path.basename(filePath)}: ${errorMessage}`
          );
        }
      })
    );

    await Promise.all(uploadTasks);
    await this.saveUploadedFilesCache();

    this.logger.info("Upload complete");
    this.logger.info(`Store: ${store.name}`);
    this.logger.info(`Uploaded: ${uploadedCount}, Skipped: ${skippedCount}, Failed: ${failedCount}`);
  }
}
