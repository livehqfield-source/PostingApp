import { test } from "node:test";
import assert from "node:assert/strict";
import { app } from "../src/app.js";

test("Capture's model pass-through only serves the listed speech-model files", async () => {
  for (const p of ["/models/Xenova/whisper-tiny/resolve/main/secret.json", "/models/evil/model/resolve/main/config.json", "/models/Xenova/whisper-tiny/resolve/main/onnx/decoder_model.onnx", "/models/Xenova/whisper-tiny/resolve/main/../../x/config.json"]) {
    const r = await app.request(p);
    assert.equal(r.status, 404, p);
  }
});
