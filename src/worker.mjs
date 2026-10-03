// Workers entry module. workerd treats every named export of the main module
// as an entrypoint, so this file exports only the default handler.
import { createWorker } from "./app.mjs";

export default createWorker();
