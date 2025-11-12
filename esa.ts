import { createClient } from "@suin/esa-api";
import * as fs from "fs/promises";
import * as path from "path";
import type { Logger } from "pino";

/**
 * Download all posts from esa team and save them to the specified directory
 */
export async function downloadAllPosts(
  outputDir: string,
  logger: Logger
): Promise<void> {
  // Get configuration from environment variables
  const token = process.env["ESA_TOKEN"];
  const team = process.env["ESA_TEAM"];

  if (!token) {
    throw new Error("ESA_TOKEN environment variable is required");
  }

  if (!team) {
    throw new Error("ESA_TEAM environment variable is required");
  }

  const client = createClient({ token });

  // Create output directory if it doesn't exist
  await fs.mkdir(outputDir, { recursive: true });

  let page = 1;
  let totalPosts = 0;
  const perPage = 100; // Maximum allowed by esa API

  while (true) {
    logger.info(`Fetching page ${page}...`);

    try {
      const response = await client.getPosts({
        teamName: team,
        perPage: perPage,
        page: page,
        q: "", // Get all posts (not filtered)
      });

      const posts = response.data.posts;

      if (!posts || posts.length === 0) {
        logger.info("No more posts to fetch");
        break;
      }

      // Save each post to a file
      for (const post of posts) {
        await savePost(post, outputDir, logger);
        totalPosts++;
      }

      logger.info(`Downloaded ${posts.length} posts (total: ${totalPosts})`);

      // Check if there are more pages
      if (posts.length < perPage) {
        logger.info("Reached last page");
        break;
      }

      page++;

      // Add a small delay to avoid rate limiting
      await new Promise((resolve) => setTimeout(resolve, 500));
    } catch (error) {
      logger.error({ error, page }, `Error fetching page ${page}`);
      throw error;
    }
  }

  logger.info({ totalPosts, outputDir: path.resolve(outputDir) }, "Download summary");
}

/**
 * Save a single post to a file
 */
async function savePost(post: any, outputDir: string, logger: Logger): Promise<void> {
  // Create directory structure based on category
  const category = post.category || "uncategorized";
  const categoryDir = path.join(outputDir, category);
  await fs.mkdir(categoryDir, { recursive: true });

  // Create filename from post number and name
  const sanitizedName = sanitizeFilename(post.name || `post-${post.number}`);
  const filename = `${post.number}_${sanitizedName}.md`;
  const filePath = path.join(categoryDir, filename);

  // Create markdown content with metadata
  const content = createMarkdownContent(post);

  // Write to file
  await fs.writeFile(filePath, content, "utf-8");

  logger.debug({ category, filename }, "Saved post");
}

/**
 * Create markdown content with frontmatter metadata
 */
function createMarkdownContent(post: any): string {
  const metadata = {
    number: post.number,
    name: post.name,
    full_name: post.full_name,
    category: post.category || "",
    tags: post.tags || [],
    created_at: post.created_at,
    updated_at: post.updated_at,
    url: post.url,
    wip: post.wip || false,
  };

  return `---
${Object.entries(metadata)
  .map(([key, value]) => {
    if (Array.isArray(value)) {
      return `${key}:\n${value.map((v) => `  - ${v}`).join("\n")}`;
    }
    return `${key}: ${JSON.stringify(value)}`;
  })
  .join("\n")}
---

${post.body_md || ""}
`;
}

/**
 * Sanitize filename to remove invalid characters
 */
function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*]/g, "-") // Replace invalid characters
    .replace(/\s+/g, "_") // Replace spaces with underscores
    .substring(0, 100); // Limit length
}
