import { config } from "dotenv";
import { Command } from "commander";
import pino from "pino";
import { downloadAllPosts } from "./esa.js";
import { FileUploader } from "./upload.js";
import { QuestionAsker } from "./ask.js";

// Load environment variables from .env file
config();

const logger = pino({
  transport: {
    target: "pino-pretty",
    options: {
      colorize: true,
      translateTime: "HH:MM:ss",
      ignore: "pid,hostname",
    },
  },
});

const program = new Command();

program
  .name("esa-gemini-rag")
  .description("CLI tool for downloading posts from esa.io and uploading to Gemini File Search")
  .version("1.0.0");

program
  .command("download")
  .description("Download all posts from esa team")
  .argument("<outputDir>", "Output directory for downloaded posts")
  .action(async (outputDir: string) => {
    try {
      await downloadAllPosts(outputDir, logger);
      logger.info("Download completed successfully!");
    } catch (error) {
      if (error instanceof Error) {
        logger.error(error.message);
      } else {
        logger.error({ error }, "Download failed");
      }
      process.exit(1);
    }
  });

program
  .command("upload <uploadDir>")
  .description("Upload files from a directory to Gemini File Search store")
  .action(async (uploadDir: string) => {
    try {
      const uploader = new FileUploader();
      await uploader.uploadDirectory(uploadDir);
    } catch (error) {
      if (error instanceof Error) {
        logger.error(error.message);
      } else {
        logger.error({ error }, "Upload failed");
      }
      process.exit(1);
    }
  });

program
  .command("ask <question>")
  .description("Ask a question about uploaded files using Gemini")
  .action(async (question: string) => {
    try {
      const asker = new QuestionAsker();
      await asker.askQuestion(question);
    } catch (error) {
      if (error instanceof Error) {
        logger.error(error.message);
      } else {
        logger.error({ error }, "Ask failed");
      }
      process.exit(1);
    }
  });

program.parse();
