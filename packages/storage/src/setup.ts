import { env } from "@documind/config";
import { createStorage, storageOptions } from "./index.ts";

const storage = createStorage(storageOptions(env));
await storage.setup(env.APP_URL);
storage.close();
console.log("File storage is ready.");
