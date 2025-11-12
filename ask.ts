import fs from "fs/promises";
import pino from "pino";
import { generateContentWithFileSearch } from "./gemini.js";
import type { UploadedFilesCache } from "./upload.js";

export class QuestionAsker {
  private cacheFilePath: string = ".uploaded-files.json";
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
   * Load uploaded files cache to get file URIs
   */
  private async loadUploadedFilesCache(): Promise<UploadedFilesCache> {
    try {
      const data = await fs.readFile(this.cacheFilePath, "utf-8");
      return JSON.parse(data);
    } catch (error) {
      throw new Error(`Failed to load uploaded files cache. Please run 'pnpm cli upload <dir>' first.`);
    }
  }

  /**
   * Ask a question about uploaded files using Gemini
   */
  async askQuestion(question: string): Promise<string> {
    // Load uploaded files cache
    const cache = await this.loadUploadedFilesCache();

    if (!cache.storeName) {
      throw new Error("No file search store found. Please upload files first using 'pnpm cli upload <dir>'");
    }

    const fileCount = Object.keys(cache.files).length;
    if (fileCount === 0) {
      throw new Error("No uploaded files found. Please upload files first using 'pnpm cli upload <dir>'");
    }

    this.logger.info(`Using store: ${cache.storeName}`);
    this.logger.info(`Found ${fileCount} uploaded files`);
    this.logger.info(`Question: ${question}`);

    // Generate content with file search
    const answer = await generateContentWithFileSearch({
      storeName: cache.storeName,
      question,
    });

    this.logger.info("Answer:");
    console.log("\n" + answer + "\n");

    return answer;
  }
}
