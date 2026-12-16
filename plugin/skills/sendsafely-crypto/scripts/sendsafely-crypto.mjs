#!/usr/bin/env node

// src/cli/main.ts
import { readFile as readFile3 } from "node:fs/promises";

// src/cli/ssCrypto.ts
import { chmod, mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

// src/base64.ts
var CHUNK = 32768;
function bytesToBase64(input) {
  const parts = Array.isArray(input) ? input : [input];
  let binary = "";
  for (const part of parts) {
    for (let i = 0; i < part.length; i += CHUNK) {
      binary += String.fromCharCode(...part.subarray(i, i + CHUNK));
    }
  }
  return btoa(binary);
}
function toUrlSafeBase64(base64) {
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "");
}

// src/checksum.ts
async function deriveChecksum(keyCode, packageCode) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(toUrlSafeBase64(keyCode)),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      salt: encoder.encode(toUrlSafeBase64(packageCode)),
      iterations: 1024
    },
    key,
    256
  );
  return Array.from(new Uint8Array(bits)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

// src/crypto.ts
import * as openpgp from "./vendor/openpgp-6.3.0/openpgp.min.mjs";
async function decryptFilePart(ciphertext, serverSecret, keyCode) {
  const message = await openpgp.readMessage({ binaryMessage: ciphertext });
  const result = await openpgp.decrypt({
    message,
    passwords: [serverSecret + keyCode],
    format: "binary",
    config: { s2kIterationCountByte: 96 }
  });
  return result.data;
}
async function decryptMessage(ciphertextBase64, serverSecret, keyCode) {
  const binary = base64ToBytes(ciphertextBase64);
  const message = await openpgp.readMessage({ binaryMessage: binary });
  const result = await openpgp.decrypt({
    message,
    passwords: [serverSecret + keyCode],
    format: "binary",
    config: { s2kIterationCountByte: 96 }
  });
  return new TextDecoder().decode(result.data);
}
function base64ToBytes(base64) {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}
async function encryptFilePart(plaintext, serverSecret, keyCode) {
  return await openpgp.encrypt({
    message: await openpgp.createMessage({ binary: plaintext }),
    passwords: [serverSecret + keyCode],
    format: "binary",
    config: { s2kIterationCountByte: 96 }
  });
}
async function encryptMessage(text, serverSecret, keyCode) {
  const encrypted = await openpgp.encrypt({
    message: await openpgp.createMessage({ text }),
    passwords: [serverSecret + keyCode],
    format: "object",
    config: { s2kIterationCountByte: 96 }
  });
  const bytes = encrypted.packets.write();
  return bytesToBase64(bytes);
}
function randomKeycode() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toUrlSafeBase64(bytesToBase64(bytes));
}
async function encryptKeycodeToPublicKey(armoredPublicKey, keyCode) {
  const publicKeys = await openpgp.readKeys({ armoredKeys: armoredPublicKey });
  if (publicKeys.length === 0) {
    throw new Error("encryptKeycodeToPublicKey: no public keys parsed");
  }
  return await openpgp.encrypt({
    message: await openpgp.createMessage({ text: keyCode }),
    encryptionKeys: publicKeys,
    config: { s2kIterationCountByte: 96, allowMissingKeyFlags: true }
  });
}

// src/cli/ssCrypto.ts
var PART_SIZE = 2621440;
var CliError = class extends Error {
  constructor(message, exitCode = 1) {
    super(message);
    this.exitCode = exitCode;
  }
};
function stateHome(env = process.env) {
  return env.SS_CRYPTO_HOME ?? path.join(homedir(), ".sendsafely", "split-send");
}
function checkPackageId(packageId) {
  if (!/^[A-Za-z0-9-]{1,64}$/.test(packageId)) {
    throw new CliError(`Invalid package_id '${packageId}'.`);
  }
  return packageId;
}
function statePath(home, packageId) {
  return path.join(home, `${checkPackageId(packageId)}.json`);
}
function linkPath(home, packageId) {
  return path.join(home, `${checkPackageId(packageId)}.link`);
}
async function writePrivate(file, data) {
  await mkdir(path.dirname(file), { recursive: true, mode: 448 });
  await chmod(path.dirname(file), 448);
  await writeFile(file, data, { mode: 384 });
  await chmod(file, 384);
}
async function loadState(home, packageId) {
  let raw;
  try {
    raw = await readFile(statePath(home, packageId), "utf8");
  } catch {
    throw new CliError(
      `No local state for package ${packageId}. Run 'sendsafely-crypto init ${packageId}' with the create_package result first.`
    );
  }
  return JSON.parse(raw);
}
async function saveState(home, state) {
  await writePrivate(statePath(home, state.packageId), JSON.stringify(state));
}
function unwrapToolResult(input) {
  if (Array.isArray(input)) return { items: input };
  if (input && typeof input === "object") {
    const obj = input;
    if (obj.structuredContent && typeof obj.structuredContent === "object") {
      return obj.structuredContent;
    }
    if (Array.isArray(obj.content)) {
      for (const block of obj.content) {
        if (block.type === "text" && typeof block.text === "string") {
          try {
            return unwrapToolResult(JSON.parse(block.text));
          } catch {
          }
        }
      }
    }
    return obj;
  }
  throw new CliError("Expected a JSON object (the tool result).");
}
function parseJson(text, what) {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliError(`Could not parse ${what} as JSON.`);
  }
}
async function init(home, packageId, createResult, force = false) {
  checkPackageId(packageId);
  const r = unwrapToolResult(createResult);
  const packageCode = r.package_code ?? r.packageCode;
  const serverSecret = r.server_secret ?? r.serverSecret;
  if (typeof packageCode !== "string" || typeof serverSecret !== "string") {
    throw new CliError(
      "init needs package_code and server_secret (pipe the create_package result on stdin)."
    );
  }
  if (r.package_id !== void 0 && r.package_id !== packageId) {
    throw new CliError(
      `package_id mismatch: argument ${packageId}, input ${JSON.stringify(r.package_id)}.`
    );
  }
  if (!force) {
    try {
      await stat(statePath(home, packageId));
      throw new CliError(
        `State for ${packageId} already exists; refusing to replace its Keycode (use --force only for a package with nothing uploaded).`
      );
    } catch (err) {
      if (err instanceof CliError) throw err;
    }
  }
  await saveState(home, {
    packageId,
    packageCode,
    serverSecret,
    keyCode: randomKeycode(),
    uploads: {}
  });
  return { status: "ok", package_id: packageId, state_file: statePath(home, packageId) };
}
function partCount(size) {
  return Math.max(1, Math.ceil(size / PART_SIZE));
}
async function plan(filePath) {
  if (!path.isAbsolute(filePath)) throw new CliError("plan needs an absolute file path.");
  const info = await stat(filePath).catch(() => {
    throw new CliError(`File not found or unreadable: ${filePath}`);
  });
  if (!info.isFile()) throw new CliError(`Not a regular file: ${filePath}`);
  return {
    file_name: path.basename(filePath),
    file_size: info.size,
    part_count: partCount(info.size),
    part_size: PART_SIZE
  };
}
var defaultPut = async (url, body) => {
  const res = await fetch(url, {
    method: "PUT",
    // openpgp returns an ArrayBuffer-backed Uint8Array; fetch's BodyInit
    // typing only accepts that narrower form.
    body,
    headers: { "Content-Length": String(body.byteLength) }
  });
  await res.arrayBuffer().catch(() => void 0);
  return { ok: res.ok, status: res.status };
};
function parseUploadUrls(input) {
  const r = unwrapToolResult(input);
  const list = r.upload_urls ?? r.uploadUrls ?? r.items;
  if (!Array.isArray(list)) throw new CliError("No upload_urls array in the URL file.");
  const map = /* @__PURE__ */ new Map();
  for (const entry of list) {
    if (typeof entry.part === "number" && typeof entry.url === "string") {
      if (!entry.url.startsWith("https://")) {
        throw new CliError(`Refusing non-https upload URL for part ${entry.part}.`);
      }
      map.set(entry.part, entry.url);
    }
  }
  return map;
}
async function readPart(filePath, part, size) {
  const start = (part - 1) * PART_SIZE;
  const length = Math.max(0, Math.min(PART_SIZE, size - start));
  const handle = await open(filePath, "r");
  try {
    const buf = new Uint8Array(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buf, read, length - read, start + read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    return buf;
  } finally {
    await handle.close();
  }
}
async function upload(home, packageId, filePath, fileId, urlsInput, put = defaultPut, log = () => void 0) {
  if (!path.isAbsolute(filePath)) throw new CliError("upload needs an absolute file path.");
  const state = await loadState(home, packageId);
  const size = (await stat(filePath)).size;
  const total = partCount(size);
  const urls = parseUploadUrls(urlsInput);
  let done = state.uploads[fileId] ?? 0;
  while (done < total) {
    const part = done + 1;
    const url = urls.get(part);
    if (!url) {
      return {
        status: "need_urls",
        need_urls_from: part,
        parts_done: done,
        part_count: total,
        message: `Call get_upload_urls(package_id, file_id, ${part}) and rerun upload with the new URL file.`
      };
    }
    const ciphertext = await encryptFilePart(
      await readPart(filePath, part, size),
      state.serverSecret,
      state.keyCode
    );
    let attempt = 0;
    for (; ; ) {
      attempt++;
      let res;
      try {
        res = await put(url, ciphertext);
      } catch (err) {
        res = { ok: false, status: 0 };
        log(`part ${part}: network error (${err instanceof Error ? err.message : String(err)})`);
      }
      if (res.ok) break;
      if (res.status === 403) {
        return {
          status: "need_urls",
          need_urls_from: part,
          parts_done: done,
          part_count: total,
          message: `Upload URL for part ${part} was rejected (HTTP 403, likely expired). Call get_upload_urls(package_id, file_id, ${part}) and rerun upload.`
        };
      }
      if (attempt >= 4) {
        throw new CliError(
          `Part ${part} failed after ${attempt} attempts (HTTP ${res.status}). Rerun upload to resume from part ${part}.`,
          4
        );
      }
      await new Promise((r) => setTimeout(r, attempt * 1e3));
    }
    done = part;
    state.uploads[fileId] = done;
    await saveState(home, state);
    log(`part ${part}/${total} uploaded`);
  }
  return {
    status: "uploaded",
    file_id: fileId,
    part_count: total,
    message: "All parts uploaded. Call complete_upload until complete is true."
  };
}
async function encryptMessageCmd(home, packageId, text) {
  if (text.length === 0) throw new CliError("Message is empty.");
  const state = await loadState(home, packageId);
  return { ciphertext: await encryptMessage(text, state.serverSecret, state.keyCode) };
}
async function finalizePrep(home, packageId, keysInput) {
  const state = await loadState(home, packageId);
  const r = unwrapToolResult(keysInput);
  const keys = r.public_keys ?? r.publicKeys ?? r.items ?? [];
  if (!Array.isArray(keys)) throw new CliError("No public_keys array in the keys file.");
  const encrypted = [];
  const failed = [];
  for (const k of keys) {
    if (typeof k.id !== "string" || typeof k.key !== "string") continue;
    try {
      encrypted.push({
        public_key_id: k.id,
        encrypted_keycode: await encryptKeycodeToPublicKey(k.key, state.keyCode)
      });
    } catch {
      failed.push(k.id);
    }
  }
  return {
    checksum: await deriveChecksum(state.keyCode, state.packageCode),
    encrypted_keycodes: encrypted,
    ...failed.length > 0 ? { keys_failed: failed } : {}
  };
}
async function link(home, packageId, bareUrl) {
  const state = await loadState(home, packageId);
  let url;
  try {
    url = new URL(bareUrl);
  } catch {
    throw new CliError("bare_url is not a URL.");
  }
  if (url.protocol !== "https:" || url.hash !== "") {
    throw new CliError("bare_url must be the https URL finalize_package returned, with no fragment.");
  }
  if (url.searchParams.get("packageCode") !== state.packageCode) {
    throw new CliError("bare_url does not belong to this package.");
  }
  const file = linkPath(home, packageId);
  await writePrivate(file, `${bareUrl}#keyCode=${state.keyCode}
`);
  return {
    status: "ok",
    link_file: file,
    message: "Keyed link written. Tell the user this path; do not read or print the file."
  };
}
async function notifyArgs(home, packageId, userApproved) {
  if (!userApproved) {
    throw new CliError(
      "notify-args prints the package Keycode so it can be passed to notify_recipients. Only run it with --user-approved, after the user agreed that the key will pass through the conversation and be sent to SendSafely to email the recipients."
    );
  }
  const state = await loadState(home, packageId);
  return {
    package_id: state.packageId,
    keycode: state.keyCode,
    note: "Pass package_id and keycode to notify_recipients after finalize_package succeeds. Do not repeat the keycode anywhere else."
  };
}
async function forget(home, packageId) {
  await rm(statePath(home, packageId), { force: true });
  await rm(linkPath(home, packageId), { force: true });
  return { status: "ok", package_id: packageId };
}
async function status(home, packageId) {
  const s = await loadState(home, packageId);
  return {
    package_id: s.packageId,
    has_keycode: s.keyCode.length > 0,
    uploads: s.uploads
  };
}

// src/cli/receive.ts
import { execFile } from "node:child_process";
import { appendFile, mkdir as mkdir2, open as open2, readFile as readFile2, rename, rm as rm2, stat as stat2, truncate, writeFile as writeFile2 } from "node:fs/promises";
import path2 from "node:path";
import { promisify } from "node:util";

// src/apps/download/utils.ts
var BARE_KEYCODE = /^[A-Za-z0-9_-]{32,128}$/;
function parseKeyInput(raw) {
  const input = raw.trim();
  if (input.length === 0) {
    return { kind: "invalid", reason: "empty" };
  }
  if (/^https?:\/\//i.test(input)) {
    let url;
    try {
      url = new URL(input);
    } catch {
      return { kind: "invalid", reason: "unparseable URL" };
    }
    const packageCode = url.searchParams.get("packageCode") ?? "";
    const fragment = input.split("#")[1] ?? "";
    let keyCode = "";
    for (const [k, v] of new URLSearchParams(fragment)) {
      if (k.toLowerCase() === "keycode") keyCode = v;
    }
    if (!keyCode) {
      return { kind: "invalid", reason: "link has no #keyCode= fragment" };
    }
    if (!packageCode) {
      return { kind: "invalid", reason: "link has no packageCode parameter" };
    }
    return { kind: "link", packageCode, keyCode };
  }
  if (BARE_KEYCODE.test(input)) {
    return { kind: "key", keyCode: input };
  }
  return { kind: "invalid", reason: "not a SendSafely link or keycode" };
}

// src/cli/receive.ts
var URL_BLOCK = 25;
function checkPackageCode(packageCode) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(packageCode)) {
    throw new CliError("Invalid package_code: expected the bare code sendsafely-crypto unlock printed.");
  }
  return packageCode;
}
function receivePath(home, packageCode) {
  return path2.join(home, "receive", `${checkPackageCode(packageCode)}.json`);
}
async function loadReceiveState(home, packageCode) {
  let raw;
  try {
    raw = await readFile2(receivePath(home, packageCode), "utf8");
  } catch {
    throw new CliError(
      "No local state for this package. Run 'sendsafely-crypto unlock --link-file <file>' (or --clipboard) first."
    );
  }
  return JSON.parse(raw);
}
async function saveReceiveState(home, state) {
  await writePrivate(receivePath(home, state.packageCode), JSON.stringify(state));
}
var run = promisify(execFile);
async function readClipboard(platform = process.platform) {
  const candidates = platform === "darwin" ? [["pbpaste", []]] : platform === "win32" ? [["powershell", ["-NoProfile", "-Command", "Get-Clipboard -Raw"]]] : [
    ["wl-paste", ["--no-newline"]],
    ["xclip", ["-selection", "clipboard", "-o"]],
    ["xsel", ["--clipboard", "--output"]]
  ];
  for (const [cmd, args] of candidates) {
    try {
      const { stdout } = await run(cmd, args, { maxBuffer: 64 * 1024 });
      return stdout;
    } catch {
    }
  }
  throw new CliError(
    "Could not read the clipboard on this machine. Ask the user to save the secure link to a file and use --link-file."
  );
}
async function unlock(home, linkText) {
  const candidate = linkText.split(/\r?\n/).map((l) => l.trim()).find((l) => /^https?:\/\//i.test(l)) ?? linkText.trim();
  const parsed = parseKeyInput(candidate);
  if (parsed.kind !== "link") {
    throw new CliError(
      parsed.kind === "key" ? "That is a bare Keycode; sendsafely-crypto unlock needs the full secure link (with packageCode and #keyCode=)." : `Not a SendSafely secure link (${parsed.reason}).`
    );
  }
  checkPackageCode(parsed.packageCode);
  const thread = new URL(candidate).searchParams.get("thread") ?? void 0;
  const checksum = await deriveChecksum(parsed.keyCode, parsed.packageCode);
  const state = {
    packageCode: parsed.packageCode,
    keyCode: parsed.keyCode,
    checksum,
    ...thread && /^[A-Za-z0-9-]{1,64}$/.test(thread) ? { packageId: thread } : {},
    progress: {},
    bytes: {},
    done: {}
  };
  await saveReceiveState(home, state);
  return {
    status: "ok",
    package_code: state.packageCode,
    ...state.packageId ? { package_id: state.packageId } : {},
    checksum,
    message: "Call begin_download(package_code, checksum), write its result to a temp file, then run sendsafely-crypto download <package_code> --manifest <file> --out <folder>."
  };
}
var defaultGet = async (url) => {
  const res = await fetch(url);
  if (!res.ok) {
    await res.arrayBuffer().catch(() => void 0);
    return { ok: false, status: res.status };
  }
  return { ok: true, status: res.status, body: new Uint8Array(await res.arrayBuffer()) };
};
function parseUrlList(list) {
  const urls = {};
  if (!Array.isArray(list)) return urls;
  for (const entry of list) {
    if (typeof entry.part === "number" && typeof entry.url === "string") {
      if (!entry.url.startsWith("https://")) {
        throw new CliError(`Refusing non-https download URL for part ${entry.part}.`);
      }
      urls[String(entry.part)] = entry.url;
    }
  }
  return urls;
}
function safeFileName(name) {
  const base = name.split(/[\\/]/).pop() ?? "";
  const cleaned = base.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "_").trim();
  return cleaned.length === 0 || /^\.+$/.test(cleaned) ? "file" : cleaned;
}
async function claimPath(dir, name) {
  const ext = path2.extname(name);
  const stem = name.slice(0, name.length - ext.length);
  for (let i = 0; ; i++) {
    const target = path2.join(dir, i === 0 ? name : `${stem} (${i})${ext}`);
    try {
      return { target, handle: await open2(target, "wx", 384) };
    } catch (err) {
      if (err.code !== "EEXIST") throw err;
    }
  }
}
function partialPath(outDir, fileId) {
  return path2.join(outDir, `.ss-partial-${fileId.replace(/[^A-Za-z0-9-]/g, "_")}`);
}
async function resumeOffset(partial, saved) {
  if (saved === void 0) return void 0;
  const size = await stat2(partial).then(
    (s) => s.size,
    () => -1
  );
  if (size < saved) return void 0;
  if (size > saved) await truncate(partial, saved);
  return saved;
}
function adoptManifest(state, manifestInput) {
  const r = unwrapToolResult(manifestInput);
  const packageId = r.package_id;
  const serverSecret = r.server_secret;
  if (typeof packageId !== "string" || typeof serverSecret !== "string") {
    throw new CliError("The manifest needs package_id and server_secret (the begin_download result).");
  }
  if (state.packageId && state.packageId !== packageId) {
    throw new CliError("The manifest is for a different package than the unlocked link.");
  }
  const files = Array.isArray(r.files) ? r.files : [];
  state.packageId = packageId;
  state.serverSecret = serverSecret;
  if (typeof r.directory_id === "string") state.directoryId = r.directory_id;
  else delete state.directoryId;
  state.files = files.map((f) => ({
    fileId: String(f.file_id),
    fileName: safeFileName(typeof f.file_name === "string" ? f.file_name : "file"),
    fileSize: Number(f.file_size ?? 0),
    parts: Math.max(1, Number(f.parts ?? 1)),
    urls: parseUrlList(f.download_urls),
    ...typeof f.file_key === "string" && f.file_key.length > 0 ? { fileKey: f.file_key } : {}
  }));
  state.messageCiphertext = typeof r.message_ciphertext === "string" && r.message_ciphertext.length > 0 ? r.message_ciphertext : null;
}
async function download(home, packageCode, opts) {
  const get = opts.get ?? defaultGet;
  const log = opts.log ?? (() => void 0);
  const state = await loadReceiveState(home, packageCode);
  if (opts.manifest !== void 0) {
    const before = state.files?.map((f) => f.fileId).join(",");
    const oldFiles = state.files ?? [];
    const oldOut = state.outDir;
    adoptManifest(state, opts.manifest);
    if (state.files?.map((f) => f.fileId).join(",") !== before) {
      if (oldOut) {
        for (const f of oldFiles) {
          if (!state.done[f.fileId]) await rm2(partialPath(oldOut, f.fileId), { force: true });
        }
      }
      state.progress = {};
      state.bytes = {};
      state.done = {};
      delete state.messageFile;
    }
  }
  if (!state.files || !state.serverSecret || !state.packageId) {
    throw new CliError("First run needs --manifest <file> with the begin_download result.");
  }
  if (opts.outDir !== void 0) {
    if (!path2.isAbsolute(opts.outDir)) throw new CliError("--out needs an absolute folder path.");
    if (state.outDir && state.outDir !== opts.outDir && Object.keys(state.progress).length > 0) {
      throw new CliError(`This download already started in ${state.outDir}; rerun with that --out.`);
    }
    state.outDir = opts.outDir;
  }
  if (!state.outDir) throw new CliError("First run needs --out <absolute folder>.");
  if (opts.urls !== void 0) {
    if (!opts.fileId) throw new CliError("--urls needs --file-id <id>.");
    const file = state.files.find((f) => f.fileId === opts.fileId);
    if (!file) throw new CliError(`No file ${opts.fileId} in this package.`);
    Object.assign(file.urls, parseUrlList(unwrapToolResult(opts.urls).download_urls));
  }
  await mkdir2(state.outDir, { recursive: true, mode: 448 });
  await saveReceiveState(home, state);
  const needUrls = (file, part, reason) => ({
    status: "need_urls",
    package_id: state.packageId,
    ...state.directoryId ? { directory_id: state.directoryId } : {},
    file_id: file.fileId,
    start_segment: part,
    end_segment: Math.min(part + URL_BLOCK - 1, file.parts),
    message: `${reason} Call get_download_urls(package_id, file_id, checksum, start_segment, end_segment${state.directoryId ? ", directory_id" : ""}), write the result to a temp file and rerun: sendsafely-crypto download ${state.packageCode} --file-id ${file.fileId} --urls <file>.`
  });
  for (const file of state.files) {
    if (state.done[file.fileId]) continue;
    let partSecret = state.serverSecret;
    let partKey = state.keyCode;
    if (file.fileKey) {
      try {
        partSecret = await decryptMessage(file.fileKey, state.serverSecret, state.keyCode);
        partKey = "";
      } catch {
        throw new CliError(
          `Could not unlock ${file.fileName}: the secure link's key does not match this workspace.`
        );
      }
    }
    const partial = partialPath(state.outDir, file.fileId);
    const bytes = state.bytes ??= {};
    let done = state.progress[file.fileId] ?? 0;
    let written = done > 0 ? await resumeOffset(partial, bytes[file.fileId]) : void 0;
    if (written === void 0) {
      done = 0;
      written = 0;
      await writeFile2(partial, new Uint8Array(0), { mode: 384 });
    }
    while (done < file.parts) {
      const part = done + 1;
      const url = file.urls[String(part)];
      if (!url) return needUrls(file, part, `No download URL for part ${part} of ${file.fileName}.`);
      let attempt = 0;
      let body;
      for (; ; ) {
        attempt++;
        let res;
        try {
          res = await get(url);
        } catch (err) {
          res = { ok: false, status: 0 };
          log(`part ${part}: network error (${err instanceof Error ? err.message : String(err)})`);
        }
        if (res.ok && res.body) {
          body = res.body;
          break;
        }
        if (res.status === 403) {
          delete file.urls[String(part)];
          await saveReceiveState(home, state);
          return needUrls(file, part, `Download URL for part ${part} was rejected (HTTP 403, likely expired).`);
        }
        if (attempt >= 4) {
          throw new CliError(
            `Part ${part} of ${file.fileName} failed after ${attempt} attempts (HTTP ${res.status}). Rerun download to resume.`,
            4
          );
        }
        await new Promise((r) => setTimeout(r, attempt * 1e3));
      }
      let plaintext;
      try {
        plaintext = await decryptFilePart(body, partSecret, partKey);
      } catch {
        throw new CliError(
          `Could not decrypt part ${part} of ${file.fileName}: the secure link's key does not match this package.`
        );
      }
      await appendFile(partial, plaintext);
      done = part;
      written += plaintext.length;
      state.progress[file.fileId] = done;
      bytes[file.fileId] = written;
      await saveReceiveState(home, state);
      log(`${file.fileName}: part ${part}/${file.parts}`);
    }
    const size = (await stat2(partial)).size;
    if (size !== written || file.fileSize > 0 && size !== file.fileSize) {
      delete state.progress[file.fileId];
      delete bytes[file.fileId];
      await rm2(partial, { force: true });
      await saveReceiveState(home, state);
      throw new CliError(
        `${file.fileName} decrypted to ${size} bytes but the package lists ${file.fileSize}. Nothing was saved for this file. Rerun download once to fetch it again; if the sizes still differ, tell the user the file could not be downloaded.`
      );
    }
    const { target, handle } = await claimPath(state.outDir, file.fileName);
    await handle.close();
    try {
      await rename(partial, target);
    } catch (err) {
      await rm2(target, { force: true });
      throw err;
    }
    state.done[file.fileId] = target;
    await saveReceiveState(home, state);
  }
  if (state.messageCiphertext && !state.messageFile) {
    const text = await decryptMessage(state.messageCiphertext, state.serverSecret, state.keyCode);
    const { target, handle } = await claimPath(state.outDir, "secure-message.txt");
    try {
      await handle.writeFile(text);
    } finally {
      await handle.close();
    }
    state.messageFile = target;
    await saveReceiveState(home, state);
  }
  const files = state.files.map((f) => ({
    file_name: f.fileName,
    path: state.done[f.fileId],
    size: f.fileSize
  }));
  return {
    status: "downloaded",
    package_id: state.packageId,
    out_dir: state.outDir,
    files,
    ...state.messageFile ? { message_file: state.messageFile } : {},
    message: "Decrypted files are in out_dir. Run sendsafely-crypto forget <package_code> to delete the stored key."
  };
}
async function attach(home, packageCode, manifestInput) {
  const recv = await loadReceiveState(home, packageCode);
  const r = unwrapToolResult(manifestInput);
  const packageId = r.package_id;
  const serverSecret = r.server_secret;
  if (typeof packageId !== "string" || typeof serverSecret !== "string") {
    throw new CliError("attach needs the begin_download result (package_id and server_secret).");
  }
  if (recv.packageId && recv.packageId !== packageId) {
    throw new CliError("The begin_download result is for a different package than the unlocked link.");
  }
  if (r.package_type !== void 0 && r.package_type !== "workspace") {
    throw new CliError("attach is only for uploading into an existing Workspace.");
  }
  let existing;
  try {
    existing = await loadState(home, packageId);
  } catch {
    existing = void 0;
  }
  if (existing && existing.keyCode !== recv.keyCode) {
    throw new CliError(
      `Local state for ${packageId} holds a different key; run 'sendsafely-crypto forget ${packageId}' first if it is stale.`
    );
  }
  await saveState(home, {
    packageId,
    packageCode,
    serverSecret,
    keyCode: recv.keyCode,
    uploads: existing?.uploads ?? {}
  });
  return {
    status: "ok",
    package_id: packageId,
    ...typeof r.root_directory_id === "string" ? { root_directory_id: r.root_directory_id } : {},
    message: "Ready to upload. For each file: sendsafely-crypto plan <path> \u2192 begin_upload(package_id, directory_id, \u2026) \u2192 sendsafely-crypto upload \u2192 complete_upload(package_id, file_id, directory_id). No finalize is needed."
  };
}
async function forgetReceive(home, packageCode) {
  const state = await loadReceiveState(home, packageCode).catch(() => void 0);
  if (state?.outDir && state.files) {
    for (const f of state.files) {
      if (!state.done[f.fileId]) await rm2(partialPath(state.outDir, f.fileId), { force: true });
    }
  }
  await rm2(receivePath(home, packageCode), { force: true });
}

// src/cli/main.ts
function flag(args, name) {
  const i = args.indexOf(name);
  if (i === -1) return void 0;
  const value = args[i + 1];
  if (value === void 0 || value.startsWith("--")) {
    throw new CliError(`${name} needs a value.`);
  }
  args.splice(i, 2);
  return value;
}
function positional(args, count, usage) {
  const rest = args.filter((a) => !a.startsWith("--"));
  if (rest.length !== count) throw new CliError(`Usage: sendsafely-crypto ${usage}`);
  return rest;
}
async function readStdin() {
  if (process.stdin.isTTY) throw new CliError("Expected input on stdin.");
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString("utf8");
}
async function readJsonFile(file, what) {
  if (!file) throw new CliError(`Missing --${what === "upload URLs" ? "urls" : "keys"} <file>.`);
  return parseJson(await readFile3(file, "utf8"), what);
}
async function run2(argv) {
  const [command, ...args] = argv;
  const home = stateHome();
  switch (command) {
    case "init": {
      const force = args.includes("--force");
      const [pkg] = positional(args, 1, "init <package_id> [--force] < create_package.json");
      return { out: await init(home, pkg, parseJson(await readStdin(), "stdin"), force), code: 0 };
    }
    case "plan": {
      const [file] = positional(args, 1, "plan <absolute_path>");
      return { out: await plan(file), code: 0 };
    }
    case "upload": {
      const fileId = flag(args, "--file-id");
      const urls = flag(args, "--urls");
      const [pkg, file] = positional(args, 2, "upload <package_id> <absolute_path> --file-id <id> --urls <file>");
      if (!fileId) throw new CliError("Missing --file-id <id>.");
      const out = await upload(
        home,
        pkg,
        file,
        fileId,
        await readJsonFile(urls, "upload URLs"),
        void 0,
        (line) => process.stderr.write(`${line}
`)
      );
      return { out, code: out.status === "need_urls" ? 3 : 0 };
    }
    case "encrypt-message": {
      const inFile = flag(args, "--in");
      const [pkg] = positional(args, 1, "encrypt-message <package_id> [--in <file>]");
      const text = inFile ? await readFile3(inFile, "utf8") : await readStdin();
      return { out: await encryptMessageCmd(home, pkg, text), code: 0 };
    }
    case "finalize-prep": {
      const keys = flag(args, "--keys");
      const [pkg] = positional(args, 1, "finalize-prep <package_id> --keys <file>");
      return { out: await finalizePrep(home, pkg, await readJsonFile(keys, "public keys")), code: 0 };
    }
    case "link": {
      const [pkg, bareUrl] = positional(args, 2, "link <package_id> <bare_url>");
      return { out: await link(home, pkg, bareUrl), code: 0 };
    }
    case "notify-args": {
      const approved = args.includes("--user-approved");
      const [pkg] = positional(args, 1, "notify-args <package_id> --user-approved");
      return { out: await notifyArgs(home, pkg, approved), code: 0 };
    }
    case "status": {
      const [pkg] = positional(args, 1, "status <package_id>");
      return { out: await status(home, pkg), code: 0 };
    }
    case "unlock": {
      const linkFile = flag(args, "--link-file");
      const clipboard = args.includes("--clipboard");
      const stdin = args.includes("--stdin");
      positional(args, 0, "unlock (--link-file <file> | --clipboard | --stdin)");
      if ([Boolean(linkFile), clipboard, stdin].filter(Boolean).length !== 1) {
        throw new CliError("unlock needs exactly one of --link-file <file>, --clipboard or --stdin.");
      }
      const text = linkFile ? await readFile3(linkFile, "utf8") : clipboard ? await readClipboard() : await readStdin();
      return { out: await unlock(home, text), code: 0 };
    }
    case "download": {
      const manifest = flag(args, "--manifest");
      const urls = flag(args, "--urls");
      const fileId = flag(args, "--file-id");
      const outDir = flag(args, "--out");
      const [code] = positional(
        args,
        1,
        "download <package_code> [--manifest <file>] [--out <folder>] [--file-id <id> --urls <file>]"
      );
      const out = await download(home, code, {
        ...manifest ? { manifest: parseJson(await readFile3(manifest, "utf8"), "manifest") } : {},
        ...urls ? { urls: parseJson(await readFile3(urls, "utf8"), "download URLs") } : {},
        ...fileId ? { fileId } : {},
        ...outDir ? { outDir } : {},
        log: (line) => process.stderr.write(`${line}
`)
      });
      return { out, code: out.status === "need_urls" ? 3 : 0 };
    }
    case "attach": {
      const manifest = flag(args, "--manifest");
      const [code] = positional(args, 1, "attach <package_code> --manifest <begin_download result>");
      if (!manifest) throw new CliError("Missing --manifest <file>.");
      return {
        out: await attach(home, code, parseJson(await readFile3(manifest, "utf8"), "manifest")),
        code: 0
      };
    }
    case "forget": {
      const [id] = positional(args, 1, "forget <package_id | package_code>");
      if (/^[A-Za-z0-9_-]{1,128}$/.test(id)) await forgetReceive(home, id);
      if (/^[A-Za-z0-9-]{1,64}$/.test(id)) await forget(home, id);
      return { out: { status: "ok", forgotten: id }, code: 0 };
    }
    default:
      throw new CliError(
        "Commands: init, plan, upload, encrypt-message, finalize-prep, link, notify-args, unlock, download, attach, status, forget."
      );
  }
}
run2(process.argv.slice(2)).then(
  ({ out, code }) => {
    process.stdout.write(`${JSON.stringify(out, null, 2)}
`);
    process.exitCode = code;
  },
  (err) => {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`${JSON.stringify({ status: "error", message })}
`);
    process.exitCode = err instanceof CliError ? err.exitCode : 1;
  }
);
