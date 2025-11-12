import { GoogleGenAI } from "@google/genai";

interface FileSearchStore {
  name: string;
  displayName?: string;
  createTime?: string;
  updateTime?: string;
}

let client: GoogleGenAI | null = null;

/**
 * Initialize Gemini client
 */
export function getClient(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env["GEMINI_API_KEY"];
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY environment variable is required");
    }
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

/**
 * Create a new file search store
 */
export async function createFileSearchStore(displayName: string): Promise<FileSearchStore> {
  const client = getClient();
  const fileSearchStore = await client.fileSearchStores.create({
    config: { displayName },
  });

  const store: FileSearchStore = {
    name: fileSearchStore.name || "",
  };
  if (fileSearchStore.displayName !== undefined) {
    store.displayName = fileSearchStore.displayName;
  }
  if (fileSearchStore.createTime !== undefined) {
    store.createTime = fileSearchStore.createTime;
  }
  if (fileSearchStore.updateTime !== undefined) {
    store.updateTime = fileSearchStore.updateTime;
  }
  return store;
}

/**
 * Upload a file to a file search store
 */
export async function uploadToStore(params: {
  file: Buffer;
  fileSearchStoreName: string;
  displayName: string;
  mimeType: string;
}): Promise<any> {
  const client = getClient();
  const blob = new Blob([params.file], { type: params.mimeType });
  const operation = await client.fileSearchStores.uploadToFileSearchStore({
    file: blob,
    fileSearchStoreName: params.fileSearchStoreName,
    config: {
      displayName: params.displayName,
      mimeType: params.mimeType,
    },
  });
  return operation;
}

/**
 * Wait for an operation to complete
 */
export async function waitForOperation(operation: any): Promise<any> {
  const client = getClient();

  // If operation already has a response, it's already done
  if (operation.response) {
    return operation;
  }

  let completedOperation = operation;
  while (!completedOperation.done && !completedOperation.response) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const operationName = operation.name;
    completedOperation = await client.operations.get(operationName);
  }
  return completedOperation;
}

/**
 * Generate content with file search
 */
export async function generateContentWithFileSearch(params: {
  storeName: string;
  question: string;
}): Promise<string> {
  const client = getClient();

  const result = await client.models.generateContent({
    model: "gemini-2.5-flash",
    contents: params.question,
    config: {
      tools: [
        {
          fileSearch: {
            fileSearchStoreNames: [params.storeName],
          },
        },
      ],
    },
  });

  if (!result || !result.candidates || result.candidates.length === 0) {
    throw new Error("No response from Gemini");
  }

  const candidate = result.candidates[0];
  if (!candidate || !candidate.content || !candidate.content.parts) {
    throw new Error("Invalid response format from Gemini");
  }

  const answer = candidate.content.parts
    .map(part => part.text || "")
    .join("");

  return answer;
}
