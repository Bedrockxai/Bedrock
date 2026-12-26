import { createRequire } from "node:module";
import { BrowserWindow, app, shell, session, dialog, ipcMain, nativeImage, safeStorage } from "electron";
import { fileURLToPath } from "node:url";
import path from "node:path";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import { randomInt } from "node:crypto";

// Ensure Windows taskbar groups windows correctly under Bedrock and displays the branded icon
if (process.platform === "win32") {
	app.setAppUserModelId("com.bedrock.desktop");
}

// Installed builds refuse debugging switches: they would let another program on this computer
// take control of the app and read decrypted API keys (complements the Electron fuses in package.json)
const BLOCKED_DEBUG_SWITCHES = ["remote-debugging-port", "remote-debugging-pipe", "remote-debugging-address", "inspect", "inspect-brk", "inspect-port", "js-flags"];
if (app.isPackaged && BLOCKED_DEBUG_SWITCHES.some((name) => app.commandLine?.hasSwitch?.(name))) {
	console.error("[Electron Main] Debugging switches are not allowed in installed builds. Exiting.");
	app.exit(1);
	process.exit(1);
}

process.on("uncaughtException", (err) => {
	console.error("[Electron Main] Uncaught exception:", err);
});
process.on("unhandledRejection", (reason) => {
	console.error("[Electron Main] Unhandled rejection:", reason);
});

const require = createRequire(import.meta.url);
var __dirname = path.dirname(fileURLToPath(import.meta.url));
process.env.APP_ROOT = path.join(__dirname, "..");

let autoUpdater = null;
try {
	const updaterModule = require("electron-updater");
	autoUpdater = updaterModule.autoUpdater;
} catch (e) {
	console.warn("[AutoUpdater] Module load error:", e?.message);
}
var VITE_DEV_SERVER_URL = process.env["VITE_DEV_SERVER_URL"];
var MAIN_DIST = path.join(process.env.APP_ROOT, "dist-electron");
var RENDERER_DIST = path.join(process.env.APP_ROOT, "dist");
process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL ? path.join(process.env.APP_ROOT, "public") : RENDERER_DIST;

// Use standard Chrome browser user agent so Google and GitHub OAuth never trigger 403 disallowed_useragent
app.userAgentFallback = process.platform === "darwin"
	? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"
	: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36";

const MIME_TYPES = {
	".html": "text/html",
	".js": "text/javascript",
	".css": "text/css",
	".json": "application/json",
	".png": "image/png",
	".jpg": "image/jpeg",
	".svg": "image/svg+xml",
	".ico": "image/x-icon",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".ttf": "font/ttf",
	".wasm": "application/wasm"
};

// Register bedrock:// custom protocol for deep-linking
if (process.defaultApp) {
	if (process.argv.length >= 2) {
		app.setAsDefaultProtocolClient("bedrock", process.execPath, [path.resolve(process.argv[1])]);
	}
} else {
	app.setAsDefaultProtocolClient("bedrock");
}

let localServerPort = 0;
const pendingAuthSessions = new Map(); // nonce -> { payload, expiresAt }

// =================== Security helpers ===================

// Only web links may be handed to the OS; other schemes (file:, ms-msdt:, search-ms:, custom
// protocol handlers) can launch local programs.
const SAFE_EXTERNAL_PROTOCOLS = new Set(["https:", "http:"]);
// The helpline in the "needs support" notice. Only these exact links: any other tel: link could dial a paid number.
const SAFE_EXTERNAL_LINKS = new Set(["tel:14416"]);
function openExternalSafe(rawUrl) {
	try {
		const parsed = new URL(rawUrl);
		if (!SAFE_EXTERNAL_PROTOCOLS.has(parsed.protocol) && !SAFE_EXTERNAL_LINKS.has(parsed.href)) {
			console.warn("[Security] Blocked openExternal for scheme:", parsed.protocol);
			return false;
		}
		shell.openExternal(parsed.toString());
		return true;
	} catch {
		return false;
	}
}

// Desktop sign-in nonces: only nonces issued through our own renderer (auth:start-external) are
// accepted by the loopback callback and the bedrock:// deep link. Single use, short-lived.
const AUTH_NONCE_RE = /^[A-Za-z0-9_-]{8,128}$/;
const AUTH_NONCE_TTL_MS = 10 * 60 * 1000;
// A delivered sign-in (token or ticket) waits for the app window only this long: a ticket dies after 120 s anyway
const AUTH_PAYLOAD_TTL_MS = 2 * 60 * 1000;
const MAX_AUTH_BODY_BYTES = 64 * 1024;
const issuedAuthNonces = new Map(); // nonce -> expiresAt

function pruneAuthState() {
	const now = Date.now();
	for (const [nonce, expiresAt] of issuedAuthNonces) {
		if (expiresAt <= now) issuedAuthNonces.delete(nonce);
	}
	for (const [nonce, entry] of pendingAuthSessions) {
		if (entry.expiresAt <= now) pendingAuthSessions.delete(nonce);
	}
}

function registerAuthNonce(nonce) {
	pruneAuthState();
	issuedAuthNonces.set(nonce, Date.now() + AUTH_NONCE_TTL_MS);
}

const AUTH_PAYLOAD_FIELDS = ["email", "name", "avatarUrl", "clerkUserId", "strategy", "token", "plan", "ticket"];

/** Validates an external sign-in payload and consumes its nonce. Returns a sanitized copy or null. */
function acceptAuthPayload(payload) {
	pruneAuthState();
	if (!payload || typeof payload !== "object" || Array.isArray(payload)) return null;
	const nonce = payload.nonce;
	if (typeof nonce !== "string" || !AUTH_NONCE_RE.test(nonce) || !issuedAuthNonces.has(nonce)) return null;
	issuedAuthNonces.delete(nonce);

	const clean = { nonce };
	for (const key of AUTH_PAYLOAD_FIELDS) {
		const value = payload[key];
		if (typeof value === "string" && value.length <= 8192) clean[key] = value;
	}
	if (typeof payload.timestamp === "number") clean.timestamp = payload.timestamp;
	pendingAuthSessions.set(nonce, { payload: clean, expiresAt: Date.now() + AUTH_PAYLOAD_TTL_MS });
	return clean;
}

/** Our own loopback origins (the app window and the external sign-in page both use them). */
function isOwnLoopbackOrigin(origin) {
	return origin === `http://127.0.0.1:${localServerPort}` || origin === `http://localhost:${localServerPort}`;
}

/**
 * "DNS rebinding" guard: a website can point its own name at 127.0.0.1 and then talk to this server as if
 * it were same-origin. Those requests carry the website's name in the Host header, so only our own
 * address is served.
 */
function isOwnLoopbackHost(hostHeader) {
	if (typeof hostHeader !== "string") return false;
	const host = hostHeader.toLowerCase();
	return host === `127.0.0.1:${localServerPort}` || host === `localhost:${localServerPort}`;
}

/** Rejects requests that a browser marks as coming from another website. */
function isTrustedLocalRequest(req) {
	const origin = req.headers.origin;
	if (origin !== undefined) return isOwnLoopbackOrigin(origin);
	// No Origin header (e.g. same-origin GET): fall back to the browser's Fetch Metadata
	const fetchSite = req.headers["sec-fetch-site"];
	return fetchSite === undefined || fetchSite === "same-origin" || fetchSite === "none";
}

/** CORS headers only for our own loopback origin (never "*"). */
function loopbackCorsHeaders(req) {
	const origin = req.headers.origin;
	return isOwnLoopbackOrigin(origin) ? { "Access-Control-Allow-Origin": origin, Vary: "Origin" } : {};
}

/**
 * Pages the app window may show (they get the preload bridges, including the API key store):
 * our own loopback server, the dev server, or the bundled renderer files. Not other local ports
 * (another program's server) and not other files on disk.
 */
function isAppPageUrl(rawUrl) {
	try {
		const parsed = new URL(rawUrl);
		if (parsed.protocol === "file:") {
			const root = path.resolve(RENDERER_DIST);
			const filePath = path.resolve(fileURLToPath(parsed));
			return filePath === root || filePath.startsWith(root + path.sep);
		}
		if (isOwnLoopbackOrigin(parsed.origin)) return true;
		return Boolean(VITE_DEV_SERVER_URL) && parsed.origin === new URL(VITE_DEV_SERVER_URL).origin;
	} catch {
		return false;
	}
}

// Browser permissions: the app only writes to the clipboard (Copy buttons). Camera, microphone,
// location, notifications, USB/serial/HID and the rest are refused, for sign-in popups too.
const ALLOWED_PAGE_PERMISSIONS = new Set(["clipboard-sanitized-write"]);
function isAllowedPermission(permission, requestingUrl) {
	return ALLOWED_PAGE_PERMISSIONS.has(permission) && isAppPageUrl(requestingUrl);
}

// Folders the user approved for 1-click export (via the native folder picker or a native
// confirmation dialog). Persisted in the main process, out of reach of page scripts.
const MAX_EXPORT_CONTENT_CHARS = 2 * 1024 * 1024;
const ALLOWED_EXPORT_NAMES = new Set([".cursorrules", ".windsurfrules"]);
const ALLOWED_EXPORT_EXTENSIONS = new Set([".md", ".txt", ".json", ".ts", ".py", ".sh", ".yaml", ".yml"]);
let approvedFolders = null;

function approvedFoldersFile() {
	return path.join(app.getPath("userData"), "approved-export-folders.json");
}

function loadApprovedFolders() {
	if (approvedFolders) return approvedFolders;
	approvedFolders = new Set();
	try {
		const list = JSON.parse(fs.readFileSync(approvedFoldersFile(), "utf-8"));
		if (Array.isArray(list)) list.filter((p) => typeof p === "string").forEach((p) => approvedFolders.add(p));
	} catch {
		// first run or unreadable file: start empty
	}
	return approvedFolders;
}

function approveFolder(realFolder) {
	const set = loadApprovedFolders();
	set.add(realFolder);
	try {
		fs.mkdirSync(path.dirname(approvedFoldersFile()), { recursive: true });
		fs.writeFileSync(approvedFoldersFile(), JSON.stringify([...set]), "utf-8");
	} catch (err) {
		console.warn("[Security] Could not persist approved export folders:", err?.message);
	}
}

function isAllowedExportFileName(fileName) {
	if (typeof fileName !== "string" || fileName.length === 0 || fileName.length > 255) return false;
	if (fileName !== path.basename(fileName) || /[\\/:*?"<>|\u0000-\u001F]/.test(fileName) || fileName === "." || fileName === "..") return false;
	if (ALLOWED_EXPORT_NAMES.has(fileName)) return true;
	return ALLOWED_EXPORT_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

function handleProtocolUrl(rawUrl) {
	if (!rawUrl || typeof rawUrl !== "string" || rawUrl.length > 32768) return;
	try {
		if (rawUrl.startsWith("bedrock://")) {
			const parsed = new URL(rawUrl.replace("bedrock://", "http://bedrock/"));
			const dataParam = parsed.searchParams.get("data");
			if (dataParam) {
				// Any website can open a bedrock:// link: accept only payloads for a nonce we issued
				const payload = acceptAuthPayload(JSON.parse(decodeURIComponent(dataParam)));
				if (!payload) {
					console.warn("[Security] Ignored bedrock:// auth payload with unknown or used nonce");
					return;
				}
				if (win && !win.isDestroyed() && win.webContents) {
					win.webContents.send("auth:external-success", payload);
				}
				if (win && !win.isDestroyed()) {
					if (win.isMinimized()) win.restore();
					win.show();
					win.setAlwaysOnTop(true);
					win.focus();
					win.setAlwaysOnTop(false);
					win.flashFrame(true);
				}
				if (process.platform === "darwin") {
					app.focus({ steal: true });
					app.dock?.bounce?.("informational");
				}
			}
		}
	} catch (e) {
		// Error type only: a JSON parse message quotes part of the input, which can hold a token or ticket
		console.warn("[Protocol] Could not read deep link payload:", e?.name || "Error");
	}
}

// =================== One lasting address for the app's pages ===================
// The browser keeps settings, privacy switches, history and library per address, and the port is a part of the
// address. A new port at every start therefore meant empty storage at every start. Each installation now draws one
// port and keeps it. It is drawn and not the same for everyone, so a website cannot simply knock at a known port.
// The range lies below the ports that Windows, macOS and Linux hand out by themselves, and has none that Chromium blocks.
const APP_PORT_MIN = 20000;
const APP_PORT_MAX = 32767;
const APP_PORT_DRAWS = 20;
// After an update the old version may need a moment to let go of the port
const APP_PORT_RETRY_MS = 250;
const APP_PORT_RETRIES = 8;

function appAddressFile() {
	return path.join(app.getPath("userData"), "app-address.json");
}

/** The port of this installation, or null on the first start (or when the file cannot be used). */
function readAppPort() {
	try {
		const port = JSON.parse(fs.readFileSync(appAddressFile(), "utf-8"))?.port;
		return Number.isInteger(port) && port >= APP_PORT_MIN && port <= APP_PORT_MAX ? port : null;
	} catch {
		return null;
	}
}

function saveAppPort(port) {
	const file = appAddressFile();
	try {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		// Written next to it and then renamed: a crash in between must not lose the address
		fs.writeFileSync(`${file}.tmp`, JSON.stringify({ port }), "utf-8");
		fs.renameSync(`${file}.tmp`, file);
	} catch (err) {
		console.warn("[LocalServer] Could not keep the app's address:", err?.message);
	}
}

/** Loopback only: other devices on the same network cannot reach this server. */
function listenOn(server, port) {
	return new Promise((resolve, reject) => {
		const failed = (err) => reject(err);
		server.once("error", failed);
		server.listen(port, "127.0.0.1", () => {
			server.off("error", failed);
			resolve(server.address().port);
		});
	});
}

/** Told once the window is there. Nothing is deleted: the storage belongs to the address that is taken right now. */
function tellAddressTaken() {
	if (!win || win.isDestroyed()) return;
	dialog.showMessageBox(win, {
		type: "info",
		buttons: ["OK"],
		title: "Bedrock",
		message: "Your settings and history are not shown right now",
		detail: "Another program is using the place where Bedrock keeps them on this computer. Nothing was deleted. Close Bedrock, restart your computer and open Bedrock again."
	})?.catch?.(() => {});
}

/** Gives the server the address of this installation. Returns the port that it has got. */
async function takeAppPort(server) {
	const saved = readAppPort();
	if (saved === null) {
		for (let draw = 0; draw < APP_PORT_DRAWS; draw++) {
			try {
				const port = await listenOn(server, randomInt(APP_PORT_MIN, APP_PORT_MAX + 1));
				saveAppPort(port);
				return port;
			} catch {
				// taken or blocked: draw another one
			}
		}
		return listenOn(server, 0);
	}
	for (let attempt = 0; attempt <= APP_PORT_RETRIES; attempt++) {
		try {
			return await listenOn(server, saved);
		} catch (err) {
			if (err?.code !== "EADDRINUSE") break;
			if (attempt < APP_PORT_RETRIES) await new Promise((resolve) => setTimeout(resolve, APP_PORT_RETRY_MS));
		}
	}
	// Somebody else has it. Its page is never opened in our window: that would show it our storage. The address stays
	// saved, so everything is back as soon as the port is free again.
	console.warn("[LocalServer] The app's address is taken. Using another one until the next start.");
	const port = await listenOn(server, 0);
	win?.webContents?.once?.("did-finish-load", tellAddressTaken);
	return port;
}

let localServerUrl = null; // promise, while the server is starting or running

/** One server for the whole run: on macOS the window can be closed and opened again while the app goes on. */
function startLocalServer() {
	localServerUrl ??= openLocalServer().catch((err) => {
		localServerUrl = null;
		throw err;
	});
	return localServerUrl;
}

function openLocalServer() {
	return new Promise((resolve, reject) => {
		const server = http.createServer((req, res) => {
			try {
				const parsedUrl = new URL(req.url, "http://127.0.0.1");

				// Only our own address is served (DNS rebinding guard)
				if (!isOwnLoopbackHost(req.headers.host)) {
					res.writeHead(403, { "Content-Type": "text/plain" });
					return res.end("Forbidden");
				}

				// Handle CORS preflight: only our own loopback origins (never "*")
				if (req.method === "OPTIONS") {
					const cors = loopbackCorsHeaders(req);
					res.writeHead(204, cors["Access-Control-Allow-Origin"]
						? {
							...cors,
							"Access-Control-Allow-Methods": "GET, POST, OPTIONS",
							"Access-Control-Allow-Headers": "Content-Type, Authorization"
						}
						: {});
					return res.end();
				}

				// Handle Desktop Auth Completion Callback from external browser
				if (req.method === "POST" && parsedUrl.pathname === "/api/desktop-auth-complete") {
					if (!isTrustedLocalRequest(req)) {
						res.writeHead(403, { "Content-Type": "application/json" });
						return res.end(JSON.stringify({ error: "Forbidden" }));
					}
					let body = "";
					let tooLarge = false;
					req.on("data", (chunk) => {
						if (tooLarge) return;
						body += chunk;
						if (body.length > MAX_AUTH_BODY_BYTES) {
							tooLarge = true;
							res.writeHead(413, { "Content-Type": "application/json", ...loopbackCorsHeaders(req) });
							res.end(JSON.stringify({ error: "Payload too large" }));
							req.destroy();
						}
					});
					req.on("end", () => {
						if (tooLarge) return;
						try {
							const payload = acceptAuthPayload(JSON.parse(body));
							if (!payload) {
								res.writeHead(403, { "Content-Type": "application/json", ...loopbackCorsHeaders(req) });
								return res.end(JSON.stringify({ error: "Unknown or expired sign-in request" }));
							}
							if (win && !win.isDestroyed() && win.webContents) {
								win.webContents.send("auth:external-success", payload);
							}
							if (win && !win.isDestroyed()) {
								if (win.isMinimized()) win.restore();
								win.show();
								win.setAlwaysOnTop(true);
								win.focus();
								win.setAlwaysOnTop(false);
								win.flashFrame(true);
							}
							if (process.platform === "darwin") {
								app.focus({ steal: true });
								app.dock?.bounce?.("informational");
							}
							res.writeHead(200, {
								"Content-Type": "application/json",
								...loopbackCorsHeaders(req)
							});
							res.end(JSON.stringify({ success: true }));
						} catch {
							res.writeHead(400, {
								"Content-Type": "application/json",
								...loopbackCorsHeaders(req)
							});
							res.end(JSON.stringify({ error: "Invalid JSON" }));
						}
					});
					return;
				}

				// Handle Auth Status Polling (same-origin only; each session can be read once)
				if (req.method === "GET" && parsedUrl.pathname === "/api/desktop-auth-status") {
					if (!isTrustedLocalRequest(req)) {
						res.writeHead(403, { "Content-Type": "application/json" });
						return res.end(JSON.stringify({ error: "Forbidden" }));
					}
					pruneAuthState();
					const nonce = parsedUrl.searchParams.get("nonce");
					if (typeof nonce === "string" && AUTH_NONCE_RE.test(nonce) && pendingAuthSessions.has(nonce)) {
						const entry = pendingAuthSessions.get(nonce);
						pendingAuthSessions.delete(nonce);
						res.writeHead(200, {
							"Content-Type": "application/json",
							...loopbackCorsHeaders(req)
						});
						return res.end(JSON.stringify({ authenticated: true, session: entry.payload }));
					}
					res.writeHead(200, {
						"Content-Type": "application/json",
						...loopbackCorsHeaders(req)
					});
					return res.end(JSON.stringify({ authenticated: false }));
				}

				// Handle Backend API Proxying for Desktop Workstation (Synthesize, RAG Grounding, Telemetry, Profiles)
				if (parsedUrl.pathname.startsWith("/api/")) {
					// Only the app's own pages may use the proxy, not another website's request to this port
					if (!isTrustedLocalRequest(req)) {
						res.writeHead(403, { "Content-Type": "application/json" });
						return res.end(JSON.stringify({ error: "Forbidden" }));
					}
					// Installed builds always talk to the production backend: an environment variable must not
					// be able to redirect every request (with the user's token) to another server.
					const hostOverride = app.isPackaged ? undefined : process.env.BEDROCK_BACKEND_HOST;
					const portOverride = app.isPackaged ? undefined : process.env.BEDROCK_BACKEND_PORT;
					const backendHost = hostOverride || "bedrockxai.com";
					const isHttps = !backendHost.includes("localhost") && !backendHost.includes("127.0.0.1");
					const transport = isHttps ? https : http;
					const port = isHttps ? 443 : (portOverride ? parseInt(portOverride, 10) : 3001);

					const cleanHeaders = { ...req.headers };
					delete cleanHeaders.host;
					delete cleanHeaders.connection;

					const proxyReq = transport.request(
						{
							hostname: backendHost,
							port,
							path: parsedUrl.pathname + parsedUrl.search,
							method: req.method,
							headers: {
								...cleanHeaders,
								host: backendHost,
							},
						},
						(proxyRes) => {
							res.writeHead(proxyRes.statusCode || 200, proxyRes.headers);
							proxyRes.pipe(res, { end: true });
						}
					);

					proxyReq.on("error", (err) => {
						console.warn("[LocalServer API Proxy] Remote proxy unreachable:", err.message);
						res.writeHead(502, {
							"Content-Type": "application/json",
							...loopbackCorsHeaders(req),
						});
						res.end(JSON.stringify({ error: "Backend proxy unreachable", message: err.message, offline: true }));
					});

					req.pipe(proxyReq, { end: true });
					return;
				}

				// Resolve inside the renderer bundle only: block ../ and encoded traversal (%2e%2e%2f)
				const rendererRoot = path.resolve(RENDERER_DIST);
				let filePath = path.resolve(rendererRoot, "." + path.sep + decodeURIComponent(parsedUrl.pathname));
				if (filePath !== rendererRoot && !filePath.startsWith(rendererRoot + path.sep)) {
					res.writeHead(403, { "Content-Type": "text/plain" });
					return res.end("Forbidden");
				}

				if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
					filePath = path.join(filePath, "index.html");
				}

				if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
					filePath = path.join(RENDERER_DIST, "index.html");
				}

				const ext = path.extname(filePath).toLowerCase();
				const contentType = MIME_TYPES[ext] || "application/octet-stream";

				const content = fs.readFileSync(filePath);
				// No CORS header: the app loads its own files same-origin; other sites must not read them
				// The address stays the same after an update, so an old copy of a page must not be used again
				res.writeHead(200, {
					"Content-Type": contentType,
					"Cache-Control": "no-cache"
				});
				res.end(content);
			} catch {
				res.writeHead(500);
				res.end("Internal Server Error");
			}
		});

		takeAppPort(server).then((port) => {
			localServerPort = port;
			server.on("error", (err) => console.error("[LocalServer]", err?.message));
			resolve(`http://127.0.0.1:${localServerPort}`);
		}, reject);
	});
}

function getAppIcon() {
	const candidates = [
		path.join(process.env.APP_ROOT, "build", "icon.ico"),
		path.join(process.env.APP_ROOT, "src-tauri", "icons", "icon.ico"),
		path.join(__dirname, "..", "src-tauri", "icons", "icon.ico"),
		path.join(process.env.VITE_PUBLIC, "favicon.ico"),
		path.join(process.env.VITE_PUBLIC, "logo.png"),
		path.join(process.env.APP_ROOT, "public", "logo.png"),
		path.join(process.env.APP_ROOT, "public", "favicon.ico")
	];
	for (const candidate of candidates) {
		try {
			if (fs.existsSync(candidate)) {
				const nImg = nativeImage.createFromPath(candidate);
				if (!nImg.isEmpty()) {
					return { path: candidate, native: nImg };
				}
			}
		} catch {}
	}
	return null;
}

var win;

function createWindow() {
	const appIcon = getAppIcon();
	win = new BrowserWindow({
		title: "Bedrock",
		width: 1200,
		height: 800,
		minWidth: 900,
		minHeight: 600,
		icon: appIcon ? appIcon.native : undefined,
		webPreferences: {
			preload: fs.existsSync(path.join(__dirname, "preload.cjs"))
				? path.join(__dirname, "preload.cjs")
				: path.join(__dirname, "preload.js"),
			webSecurity: true, // Maximum security: strictly enforce Same-Origin Policy
			contextIsolation: true, // Strict sandbox isolation between preload and page
			nodeIntegration: false, // Prevent page scripts from accessing Node APIs
			allowRunningInsecureContent: false, // Disallow HTTP content over HTTPS
			devTools: !app.isPackaged, // DevTools only in development builds
			sandbox: true // OS-level renderer sandbox; preload.cjs only uses contextBridge/ipcRenderer/webFrame
		},
		autoHideMenuBar: true
	});

	if (appIcon && appIcon.native) {
		win.setIcon(appIcon.native);
	}

	// Remove default application menu
	win.removeMenu();

	win.on("closed", () => {
		win = null;
	});

	win.webContents.on("did-fail-load", (event, errorCode, errorDescription, validatedURL) => {
		console.error("[Electron] Failed to load URL:", validatedURL, errorCode, errorDescription);
	});



	// =================== Navigation & Phishing Guard ===================
	// Prevent malicious scripts from navigating the app to arbitrary remote domains
	win.webContents.on("will-navigate", (event, navigationUrl) => {
		try {
			if (navigationUrl.startsWith("bedrock://")) {
				event.preventDefault();
				handleProtocolUrl(navigationUrl);
				return;
			}
			if (!isAppPageUrl(navigationUrl)) {
				event.preventDefault();
				openExternalSafe(navigationUrl); // http/https only; local files and other schemes are dropped
			}
		} catch {
			event.preventDefault();
		}
	});

	// Same rule for server-side redirects of the main page
	win.webContents.on("will-redirect", (event, redirectUrl, _isInPlace, isMainFrame) => {
		if (isMainFrame !== false && !isAppPageUrl(redirectUrl)) {
			event.preventDefault();
		}
	});

	// Restrict window.open / popups: Allow in-app authentication popups safely, open external web links in system browser
	win.webContents.setWindowOpenHandler(({ url }) => {
		try {
			if (url === "about:blank" || url.startsWith("about:")) {
				return {
					action: "allow",
					overrideBrowserWindowOptions: {
						width: 540,
						height: 720,
						autoHideMenuBar: true,
						webPreferences: POPUP_WEB_PREFERENCES
					}
				};
			}

			const parsed = new URL(url);
			// Allow Google OAuth, GitHub OAuth, Clerk authentication, and local loopback popups in-app (exact hosts).
			// Sign-in hosts over https only; plain http only for this computer's own loopback address.
			if (isSafePopupUrl(parsed) && isAuthPopupHost(parsed.hostname)) {
				return {
					action: "allow",
					overrideBrowserWindowOptions: {
						width: 540,
						height: 720,
						autoHideMenuBar: true,
						webPreferences: POPUP_WEB_PREFERENCES
					}
				};
			}

			// Open documentation / external links in external system browser (http/https only)
			openExternalSafe(url);
		} catch {
			// Ignore invalid URLs
		}
		return { action: "deny" };
	});

	// Sign-in popups: they may follow the OAuth redirects (https, or back to the loopback app), but cannot
	// load local files or other schemes, and cannot open further in-app windows (links go to the system browser).
	win.webContents.on("did-create-window", (child) => {
		const guard = (event, targetUrl) => {
			try {
				if (targetUrl.startsWith("about:blank") || isSafePopupUrl(new URL(targetUrl))) return;
			} catch {
				// invalid URL: blocked below
			}
			event.preventDefault();
			console.warn("[Security] Blocked popup navigation to:", String(targetUrl).slice(0, 120));
		};
		child.webContents.on("will-navigate", guard);
		child.webContents.on("will-redirect", guard);
		child.webContents.setWindowOpenHandler(({ url: nestedUrl }) => {
			openExternalSafe(nestedUrl);
			return { action: "deny" };
		});
	});

	win.webContents.on("did-finish-load", () => {
		if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
			win.webContents.setZoomFactor(0.92);
			win.webContents.executeJavaScript("window.IS_ELECTRON = true; window.isDesktopApp = true;").catch(() => {});
		}
	});

	setupAutoUpdater();

	if (VITE_DEV_SERVER_URL) {
		win.loadURL(`${VITE_DEV_SERVER_URL}/?desktop=true#/login`);
	} else {
		startLocalServer().then((url) => {
			if (win && !win.isDestroyed()) {
				win.loadURL(`${url}/?desktop=true#/login`);
			}
		}).catch(() => {
			if (win && !win.isDestroyed()) {
				win.loadFile(path.join(RENDERER_DIST, "index.html"), {
					query: { desktop: "true" },
					hash: "/login"
				});
			}
		});
	}
}

let autoUpdaterInitialized = false;

function sendUpdaterStatus(statusData) {
	if (win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed()) {
		win.webContents.send("updater:status", statusData);
	}
}

function setupAutoUpdater() {
	if (!autoUpdater || autoUpdaterInitialized) return;
	autoUpdaterInitialized = true;

	try {
		autoUpdater.autoDownload = true;
		autoUpdater.autoInstallOnAppQuit = true;
		autoUpdater.logger = console;

		autoUpdater.setFeedURL({
			provider: "github",
			owner: "Bedrockxai",
			repo: "Bedrock",
			releaseType: "release"
		});

		autoUpdater.on("checking-for-update", () => {
			console.log("[AutoUpdater] Checking for updates...");
			sendUpdaterStatus({ status: "checking" });
		});

		autoUpdater.on("update-available", (info) => {
			console.log(`[AutoUpdater] Update available: v${info.version}`);
			sendUpdaterStatus({
				status: "available",
				version: info.version,
				releaseNotes: info.releaseNotes,
			});
		});

		autoUpdater.on("update-not-available", (_info) => {
			console.log("[AutoUpdater] App is up to date.");
			sendUpdaterStatus({
				status: "up-to-date",
				currentVersion: app.getVersion(),
			});
		});

		autoUpdater.on("download-progress", (progressObj) => {
			sendUpdaterStatus({
				status: "downloading",
				percent: Math.round(progressObj.percent),
				bytesPerSecond: progressObj.bytesPerSecond,
				transferred: progressObj.transferred,
				total: progressObj.total,
			});
		});

		autoUpdater.on("update-downloaded", (info) => {
			console.log(`[AutoUpdater] Update downloaded: v${info.version}`);
			sendUpdaterStatus({
				status: "downloaded",
				version: info.version,
			});

			const dialogParent = (win && !win.isDestroyed()) ? win : undefined;
			dialog.showMessageBox(dialogParent, {
				type: "info",
				buttons: ["Restart Now", "Later"],
				defaultId: 0,
				cancelId: 1,
				title: "Update Ready - Bedrock",
				message: `Bedrock v${info.version} is available!`,
				detail: "A new version has been downloaded. Restart to apply update now.",
				noLink: true,
			}).then(({ response }) => {
				if (response === 0) {
					autoUpdater.quitAndInstall();
				}
			}).catch(() => {});
		});

		autoUpdater.on("error", (err) => {
			console.warn("[AutoUpdater] Error during check:", err?.message || err);
			const rawMsg = err?.message || String(err || "");
			let friendlyMsg = rawMsg.split("\n")[0];
			if (rawMsg.includes("404") || rawMsg.includes("latest.yml")) {
				friendlyMsg = "No published releases found on GitHub (Bedrockxai/Bedrock). You are running the latest local build.";
			} else if (rawMsg.includes("ERR_INTERNET_DISCONNECTED") || rawMsg.includes("ENOTFOUND")) {
				friendlyMsg = "Network disconnected. Please check your internet connection.";
			} else if (rawMsg.includes("HttpError")) {
				friendlyMsg = "Unable to fetch release details from GitHub. Please try again later.";
			}
			sendUpdaterStatus({
				status: "error",
				error: friendlyMsg,
			});
		});

		// Check automatically 8 seconds after window launch in packaged build
		setTimeout(() => {
			if (app.isPackaged) {
				autoUpdater.checkForUpdates().catch((err) => {
					console.warn("[AutoUpdater] Initial check error:", err?.message);
				});
			}
		}, 8000);
	} catch (err) {
		console.warn("[AutoUpdater] Setup error:", err);
	}
}

// IPC Handlers for manual checks from settings / banner
ipcMain.handle("updater:check", async () => {
	if (autoUpdater && app.isPackaged) {
		try {
			const res = await autoUpdater.checkForUpdates();
			return { success: true, updateInfo: res?.updateInfo };
		} catch (err) {
			const rawMsg = err?.message || String(err || "");
			let friendlyMsg = rawMsg.split("\n")[0];
			if (rawMsg.includes("404") || rawMsg.includes("latest.yml")) {
				friendlyMsg = "No published releases found on GitHub (Bedrockxai/Bedrock). You are running the latest local build.";
			}
			return { success: false, error: friendlyMsg };
		}
	}
	return {
		success: true,
		status: "dev-mode",
		message: "Auto-updater checks are active in packaged desktop build.",
		currentVersion: app.getVersion(),
	};
});

ipcMain.handle("updater:install", () => {
	if (autoUpdater) {
		autoUpdater.quitAndInstall();
	}
});

ipcMain.handle("updater:get-version", () => {
	return app.getVersion();
});

// Native authentication IPC handlers
ipcMain.handle("auth:get-local-port", () => localServerPort);

ipcMain.handle("auth:start-external", async (_event, options) => {
	const { strategy, mode, nonce } = options && typeof options === "object" ? options : {};
	const safeStrategy = typeof strategy === "string" && /^oauth_[a-z0-9_]{1,32}$/.test(strategy) ? strategy : "oauth_google";
	const safeMode = mode === "login" || mode === "register" ? mode : "register";
	if (typeof nonce !== "string" || !AUTH_NONCE_RE.test(nonce)) {
		return { success: false, error: "Invalid sign-in request." };
	}
	// Only this nonce will be accepted back from the browser / bedrock:// deep link
	registerAuthNonce(nonce);

	const port = localServerPort;
	const authUrl = `http://127.0.0.1:${port}/#/browser-auth?strategy=${encodeURIComponent(safeStrategy)}&mode=${encodeURIComponent(safeMode)}&nonce=${encodeURIComponent(nonce)}&port=${port}`;

	// Open the authentication screen directly in the user's system default browser (Chrome, Edge, etc.)
	openExternalSafe(authUrl);
	return { success: true, url: authUrl };
});

// Native filesystem 1-click export IPC handlers
ipcMain.handle("file:select-folder", async () => {
	try {
		const targetWin = (win && !win.isDestroyed()) ? win : (BrowserWindow.getFocusedWindow() || undefined);
		const result = await dialog.showOpenDialog(targetWin, {
			title: "Select Project Root Folder for Bedrock Rules",
			properties: ["openDirectory", "createDirectory"],
			buttonLabel: "Select Folder"
		});
		if (result.canceled || !result.filePaths.length) {
			return { canceled: true };
		}
		// The user picked this folder in a native dialog: approve it for 1-click exports
		approveFolder(fs.realpathSync(result.filePaths[0]));
		return { canceled: false, folderPath: result.filePaths[0] };
	} catch (err) {
		return { canceled: true, error: err?.message || String(err) };
	}
});

ipcMain.handle("file:save-to-folder", async (_event, options) => {
	try {
		const { folderPath, fileName, content } = options && typeof options === "object" ? options : {};
		if (typeof folderPath !== "string" || folderPath.length === 0 || folderPath.length > 1024 || !path.isAbsolute(folderPath)) {
			return { success: false, error: "Invalid destination folder." };
		}
		if (!isAllowedExportFileName(fileName)) {
			return { success: false, error: "This file name or type cannot be saved." };
		}
		if (typeof content !== "string" || content.length > MAX_EXPORT_CONTENT_CHARS) {
			return { success: false, error: "File content is missing or too large." };
		}
		if (!fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) {
			return { success: false, error: "Destination folder does not exist." };
		}

		// Write only into folders the user approved in a native dialog (page scripts cannot fake this)
		const realFolder = fs.realpathSync(folderPath);
		if (!loadApprovedFolders().has(realFolder)) {
			const targetWin = (win && !win.isDestroyed()) ? win : (BrowserWindow.getFocusedWindow() || undefined);
			const { response } = await dialog.showMessageBox(targetWin, {
				type: "question",
				buttons: ["Allow", "Cancel"],
				defaultId: 1,
				cancelId: 1,
				title: "Allow file export - Bedrock",
				message: "Allow Bedrock to save files in this folder?",
				detail: `${realFolder}\n\nFile: ${fileName}`,
				noLink: true,
			});
			if (response !== 0) {
				return { success: false, canceled: true, error: "Folder access was not allowed." };
			}
			approveFolder(realFolder);
		}

		const fullPath = path.join(realFolder, fileName);
		if (path.dirname(fullPath) !== realFolder) {
			return { success: false, error: "Invalid file name." };
		}
		fs.writeFileSync(fullPath, content, "utf-8");
		return { success: true, filePath: fullPath, fileName };
	} catch (err) {
		return { success: false, error: err?.message || String(err) };
	}
});

ipcMain.handle("file:save-with-dialog", async (_event, options) => {
	try {
		const { defaultFileName, content, title: rawTitle } = options && typeof options === "object" ? options : {};
		if (typeof content !== "string" || content.length > MAX_EXPORT_CONTENT_CHARS) {
			return { success: false, error: "File content is missing or too large." };
		}
		const targetWin = (win && !win.isDestroyed()) ? win : (BrowserWindow.getFocusedWindow() || undefined);
		const safeFileName = typeof defaultFileName === "string" && defaultFileName.length <= 255 && defaultFileName
			? path.basename(defaultFileName)
			: "system-prompt.md";
		const title = typeof rawTitle === "string" ? rawTitle.slice(0, 200) : undefined;
		const ext = path.extname(safeFileName).replace(".", "") || "md";
		const result = await dialog.showSaveDialog(targetWin, {
			title: title || `Save ${safeFileName}`,
			defaultPath: safeFileName,
			filters: [
				{ name: "Rule / Config Files", extensions: [ext, "cursorrules", "md", "windsurfrules", "json", "txt", "ts", "py"] },
				{ name: "All Files", extensions: ["*"] }
			]
		});
		if (result.canceled || !result.filePath) {
			return { canceled: true };
		}
		fs.writeFileSync(result.filePath, content, "utf-8");
		return { success: true, filePath: result.filePath };
	} catch (err) {
		return { success: false, error: err?.message || String(err) };
	}
});

// ---- Content-Security-Policy (kept in line with the website's policy in vercel.json) ----
const DEV_CSP = "default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: http://localhost:* http://127.0.0.1:* https://*.clerk.accounts.dev https://*.clerk.com https://clerk.com https://accounts.google.com https://*.google.com https://*.googleapis.com https://github.com https://*.github.com https://fonts.googleapis.com https://fonts.gstatic.com https://bedrockxai.com https://bedrock-steel.vercel.app; object-src 'none'; base-uri 'self';";
// sha256 of the inline popup-closing script in index.html (LF and CRLF checkouts)
const INDEX_INLINE_SCRIPT_HASHES = "'sha256-4Bo01ZNy7SnDqO38T4qi0U10NKwmezB9OuofGmwyLtw=' 'sha256-KO0VPu5IYIyjwTyCO1dKZTc5y6RrRCB+BOVbBG7UA5U='";
const CLERK_HOSTS = "https://quick-lobster-2101.clerk.accounts.dev https://*.clerk.com https://clerk.com https://*.protect.clerk.com https://clerk.bedrockxai.com https://accounts.bedrockxai.com";
const APP_CSP = [
	"default-src 'self'",
	`script-src 'self' ${INDEX_INLINE_SCRIPT_HASHES} ${CLERK_HOSTS} https://challenges.cloudflare.com https://us-assets.i.posthog.com`,
	"style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
	"font-src 'self' data: https://fonts.gstatic.com",
	"img-src 'self' data: blob: https:",
	"media-src 'self' blob:",
	`connect-src 'self' http://127.0.0.1:* http://localhost:* https://bedrockxai.com https://*.bedrockxai.com https://bedrock-steel.vercel.app ${CLERK_HOSTS} https://*.protect.clerk.com:* https://clerk-telemetry.com https://*.ingest.us.sentry.io https://us.i.posthog.com https://us-assets.i.posthog.com https://generativelanguage.googleapis.com https://api.groq.com https://api.openai.com https://openrouter.ai https://api-inference.huggingface.co https://api.perplexity.ai https://api.github.com https://api.anthropic.com https://api.mistral.ai https://api.x.ai https://api.deepseek.com https://api.cohere.com`,
	`frame-src 'self' https://challenges.cloudflare.com ${CLERK_HOSTS}`,
	"worker-src 'self' blob:",
	"object-src 'none'",
	"base-uri 'self'",
	"form-action 'self'"
].join("; ");

/** Returns the CSP for a response, or null to leave the response's own headers untouched. */
function cspForResponse(url) {
	if (VITE_DEV_SERVER_URL) return DEV_CSP;
	if (!localServerPort || typeof url !== "string") return null;
	let parsed;
	try {
		parsed = new URL(url);
	} catch {
		return null;
	}
	const isOwnServer =
		parsed.protocol === "http:" &&
		(parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost") &&
		parsed.port === String(localServerPort);
	if (!isOwnServer) return null;
	if (parsed.pathname.startsWith("/sandbox/")) {
		// Explicit origin instead of 'self': the sandboxed frame has an opaque origin
		const own = `http://127.0.0.1:${localServerPort} http://localhost:${localServerPort}`;
		return `default-src 'none'; script-src ${own} 'unsafe-eval'; worker-src blob:; frame-ancestors ${own}`;
	}
	return APP_CSP;
}

// In-app popups only for exact sign-in hosts (a name merely containing "google" is not enough)
// Clerk: the production instance and Bedrock's own test instance only (anyone can create another *.accounts.dev)
const AUTH_POPUP_HOSTS = new Set(["accounts.google.com", "github.com", "clerk.com", "localhost", "127.0.0.1", "clerk.bedrockxai.com", "accounts.bedrockxai.com", "quick-lobster-2101.clerk.accounts.dev", "quick-lobster-2101.accounts.dev"]);
const AUTH_POPUP_HOST_SUFFIXES = [".clerk.com"];

function isAuthPopupHost(hostname) {
	const host = String(hostname || "").toLowerCase();
	return AUTH_POPUP_HOSTS.has(host) || AUTH_POPUP_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

// https anywhere; plain http only to our own server (or the dev server). Not to other local ports: when another
// program has taken this installation's address, a popup there could read the app's storage.
function isSafePopupUrl(parsed) {
	if (parsed.protocol === "https:") return true;
	return parsed.protocol === "http:" && isAppPageUrl(parsed.href);
}

const POPUP_WEB_PREFERENCES = {
	webSecurity: true,
	devTools: false,
	contextIsolation: true,
	nodeIntegration: false,
	sandbox: true
};

// OS-encrypted storage for the renderer's API keys (Windows DPAPI / macOS Keychain via safeStorage).
// Values are kept encrypted in userData/secure-store.json instead of plain text in localStorage.
const SECURE_STORE_KEYS = new Set(["bedrock_api_keys"]);
const MAX_SECURE_VALUE_CHARS = 64 * 1024;

function secureStoreFile() {
	return path.join(app.getPath("userData"), "secure-store.json");
}

function readSecureStore() {
	try {
		const parsed = JSON.parse(fs.readFileSync(secureStoreFile(), "utf-8"));
		return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
	} catch {
		return {};
	}
}

function writeSecureStore(store) {
	const file = secureStoreFile();
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const tmp = `${file}.tmp`;
	fs.writeFileSync(tmp, JSON.stringify(store), "utf-8");
	fs.renameSync(tmp, file);
}

ipcMain.handle("secrets:load", () => {
	if (!safeStorage.isEncryptionAvailable()) return { available: false, values: {} };
	const store = readSecureStore();
	const values = {};
	for (const key of SECURE_STORE_KEYS) {
		if (typeof store[key] !== "string") continue;
		try {
			values[key] = safeStorage.decryptString(Buffer.from(store[key], "base64"));
		} catch (err) {
			console.warn("[SecureStore] Could not decrypt a stored value:", err?.message || err);
		}
	}
	return { available: true, values };
});

ipcMain.handle("secrets:save", (_event, key, value) => {
	try {
		if (!SECURE_STORE_KEYS.has(key)) return { success: false, error: "Unknown secure key." };
		if (value !== null && (typeof value !== "string" || value.length > MAX_SECURE_VALUE_CHARS)) {
			return { success: false, error: "Value is missing or too large." };
		}
		if (!safeStorage.isEncryptionAvailable()) return { success: false, error: "OS encryption is not available." };
		const store = readSecureStore();
		if (value === null) delete store[key];
		else store[key] = safeStorage.encryptString(value).toString("base64");
		writeSecureStore(store);
		return { success: true };
	} catch (err) {
		return { success: false, error: err?.message || String(err) };
	}
});

// Enforce single instance lock (prevents duplicate malicious sidecar injection)
const hasSingleInstanceLock = app.requestSingleInstanceLock();
if (!hasSingleInstanceLock) {
	app.quit();
} else {
	// Handle protocol URL on macOS
	app.on("open-url", (event, url) => {
		event.preventDefault();
		handleProtocolUrl(url);
	});

	// Handle second-instance deep linking on Windows
	app.on("second-instance", (_event, argv) => {
		if (win && !win.isDestroyed()) {
			if (win.isMinimized()) win.restore();
			win.show();
			win.setAlwaysOnTop(true);
			win.focus();
			win.setAlwaysOnTop(false);
		} else {
			createWindow();
		}
		if (Array.isArray(argv)) {
			const deepLink = argv.find((arg) => typeof arg === "string" && arg.startsWith("bedrock://"));
			if (deepLink) {
				handleProtocolUrl(deepLink);
			}
		}
	});

	// Every window the app ever creates: no embedded <webview>, and no new windows unless a window
	// sets its own stricter rule (the main window does in createWindow). Links go to the system browser.
	app.on("web-contents-created", (_event, contents) => {
		contents.on("will-attach-webview", (event) => event.preventDefault());
		contents.setWindowOpenHandler(({ url }) => {
			openExternalSafe(url);
			return { action: "deny" };
		});
	});

	app.on("window-all-closed", () => {
		if (process.platform !== "darwin") {
			app.quit();
			win = null;
		}
	});

	app.on("activate", () => {
		if (!win || win.isDestroyed()) {
			createWindow();
		}
	});

	app.whenReady().then(() => {
		// Content-Security-Policy. Packaged builds: strict policy on the app's own loopback pages
		// (no eval, no inline scripts except the hashed popup script in index.html); the code-node
		// sandbox page alone may eval. Responses from other sites (Clerk, Google, GitHub) keep their
		// own headers. Dev server: the old permissive policy (Vite HMR needs inline/eval).
		session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
			const policy = cspForResponse(details.url);
			if (!policy) {
				callback({});
				return;
			}
			callback({
				responseHeaders: {
					...details.responseHeaders,
					"Content-Security-Policy": [policy]
				}
			});
		});

		session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
			callback(isAllowedPermission(permission, details?.requestingUrl || webContents?.getURL?.() || ""));
		});
		session.defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
			isAllowedPermission(permission, requestingOrigin || "")
		);

		// Check for protocol launch URL on Windows initial startup
		if (process.platform === "win32" && Array.isArray(process.argv)) {
			const initialDeepLink = process.argv.find((arg) => typeof arg === "string" && arg.startsWith("bedrock://"));
			if (initialDeepLink) {
				setTimeout(() => handleProtocolUrl(initialDeepLink), 1500);
			}
		}

		createWindow();
	});
}

export { MAIN_DIST, RENDERER_DIST, VITE_DEV_SERVER_URL };
