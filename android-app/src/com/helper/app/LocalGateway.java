package com.helper.app;

import com.helper.app.core.agent.AgentRuntime;
import com.helper.app.core.agent.OperitAgentExecutor;
import com.helper.app.core.context.ContextManager;
import com.helper.app.core.attachment.AttachmentManager;
import com.helper.app.core.attachment.WorkspaceFileSystem;
import com.helper.app.core.config.ConfigStore;
import com.helper.app.core.log.AppLogger;
import com.helper.app.core.log.PromptAuditStore;
import com.helper.app.core.plugin.PluginDefinition;
import com.helper.app.core.memory.MemoryStore;
import com.helper.app.core.memory.MemoryTableStore;
import com.helper.app.core.role.RoleResourceStore;
import com.helper.app.core.plugin.PluginManager;
import com.helper.app.core.prompt.OperitPromptTemplates;
import com.helper.app.core.prompt.PromptContext;
import com.helper.app.core.prompt.PromptHook;
import com.helper.app.core.prompt.ProtocolViewBuilder;
import com.helper.app.core.prompt.SystemPromptEngine;
import com.helper.app.core.tool.BuiltinToolsBootstrap;
import com.helper.app.core.tool.ToolOutputGuard;
import com.helper.app.core.tool.ToolRegistry;
import com.helper.app.gateway.BackupService;
import com.helper.app.gateway.SessionSummaryService;
import com.helper.app.gateway.MemoryTableService;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.Charset;
import java.util.HashMap;
import java.util.Map;

/**
 * App 进程内的本地 HTTP 网关（Operit 架构轻量内核 · Stage 2）。
 * 统一调度：ConfigStore + SystemPromptEngine + ToolRegistry + WorkspaceFileSystem
 *          + AttachmentManager + AgentRuntime + AppLogger + PromptAuditStore。
 */
public final class LocalGateway {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final Charset ASCII = Charset.forName("US-ASCII");
    public static final String KERNEL_VERSION = "1.6.9";
    public static final String SKILL_LEAD = SystemPromptEngine.SKILL_LEAD;

    /** 内置引擎架构能力手册。 */
    public static String manual() {
        return OperitPromptTemplates.appManual();
    }

    /** 全局系统指南。 */
    public static String guideRules() {
        return OperitPromptTemplates.coreGuide();
    }

    /** 兼容旧契约：全局指南 + 架构能力手册。 */
    public static String globalGuide() {
        return guideRules() + "\n\n" + manual();
    }

    public static String normalizeEffort(String e) {
        return ConfigStore.normalizeEffort(e);
    }

    private final Settings settings;
    private final Channels channels;
    private final Skills skills;
    private final Tools tools;
    private final Store store;
    public interface AssetProvider { byte[] read(String relPath); }
    public interface BackgroundHost {
        void onActiveJobsChanged(int activeCount);
        void onReplyFinished(String agentId, String agentName, String preview, boolean failed, boolean notifyEnabled, boolean hasActiveViewer);
    }
    private volatile BackgroundHost backgroundHost;
    private final Object promptAssembleLock = new Object();
    private final java.util.concurrent.ConcurrentHashMap<String, ChatJob> chatJobs = new java.util.concurrent.ConcurrentHashMap<String, ChatJob>();
    private final byte[] page;
    private AssetProvider assetProvider;
    private final BackupService backupService;
    private final SessionSummaryService summaryService;
    private final MemoryTableStore memoryTableStore;
    private final MemoryTableService memoryTableService;

    // Operit 风格核心子系统
    private final ConfigStore configStore;
    private final AppLogger logger;
    private final PromptAuditStore promptAudit;
    private volatile JSONObject lastRealRequest = null;
    private volatile JSONArray lastHitWorldbooks = new JSONArray();
    private volatile String pendingRenderedPresetMain = null;
    private volatile java.util.List<JSONObject> pendingRenderedPresetDepth = null;
    private volatile java.util.List<JSONObject> lastDepthWorldbooks = new java.util.ArrayList<JSONObject>();
    private final SystemPromptEngine promptEngine;
    private final WorkspaceFileSystem workspaceFs;
    private final AttachmentManager attachmentManager;
    private final ToolRegistry toolRegistry;
    private final ToolOutputGuard toolOutputGuard;
    private final AgentRuntime agentRuntime;
    private final OperitAgentExecutor operitExecutor;
    private final PluginManager pluginManager;
    private final MemoryStore memoryStore;
    private final RoleResourceStore roleResources;

    private ServerSocket server;
    private Thread acceptThread;
    private java.util.concurrent.ExecutorService httpPool;
    private volatile boolean running;

    public LocalGateway(Settings settings, Store store, byte[] page) {
        this(settings, store, page, null, null, null);
    }

    public LocalGateway(Settings settings, Store store, byte[] page, Channels channels) {
        this(settings, store, page, channels, null, null);
    }

    public LocalGateway(Settings settings, Store store, byte[] page, Channels channels, Skills skills) {
        this(settings, store, page, channels, skills, null);
    }

    public LocalGateway(Settings settings, Store store, byte[] page, Channels channels, Skills skills, Tools tools) {
        this.settings = settings;
        this.store = store;
        this.page = page;
        this.channels = channels;
        this.skills = skills;
        this.tools = tools;

        File dataDir = store.file().getParentFile();
        File sandboxDir = (tools != null && tools.sandbox() != null)
                ? tools.sandbox()
                : new File(dataDir, "toolfiles");

        this.configStore = new ConfigStore(dataDir);
        this.logger = new AppLogger(dataDir);
        this.promptAudit = new PromptAuditStore(dataDir);
        this.promptEngine = new SystemPromptEngine();
        this.workspaceFs = new WorkspaceFileSystem(sandboxDir);
        this.attachmentManager = new AttachmentManager();
        this.toolRegistry = new ToolRegistry(dataDir, this.logger);
        this.memoryStore = new MemoryStore(dataDir, this.logger);
        this.roleResources = new RoleResourceStore(dataDir);
        BuiltinToolsBootstrap.registerAll(this.toolRegistry, this.tools, this.workspaceFs, this.memoryStore, this.logger);
        this.toolOutputGuard = new ToolOutputGuard(sandboxDir);
        this.agentRuntime = new AgentRuntime(this.toolRegistry, this.toolOutputGuard, this.logger);
        this.operitExecutor = new OperitAgentExecutor(this.toolRegistry, this.toolOutputGuard, this.logger);
        this.pluginManager = new PluginManager(dataDir, this.logger);
        this.pluginManager.syncToKernel(this.promptEngine, this.toolRegistry);

        this.memoryTableStore = new MemoryTableStore(dataDir);
        this.memoryTableService = new MemoryTableService(this.store, this.channels, this.configStore, this.memoryTableStore);
        this.backupService = new BackupService(this.store, this.channels, this.skills, this.configStore,
                this.pluginManager, this.roleResources, this.memoryStore, this.memoryTableStore, this.promptEngine, this.toolRegistry, this.logger);
        this.summaryService = new SessionSummaryService(this.store, this.channels, this.configStore, this.memoryStore);
        this.logger.info("GATEWAY", "Helper kernel initialized: " + KERNEL_VERSION
                + " (tools=" + this.toolRegistry.count()
                + ", plugins=" + this.pluginManager.count() + ")");
    }

    public SystemPromptEngine promptEngine() { return promptEngine; }
    public ToolRegistry toolRegistry() { return toolRegistry; }
    public AppLogger logger() { return logger; }
    public void registerPromptHook(PromptHook hook) { promptEngine.registerHook(hook); }

    public void setAssetProvider(AssetProvider p) { this.assetProvider = p; }
    public void setBackgroundHost(BackgroundHost h) { this.backgroundHost = h; }

    public int port() {
        return server == null ? -1 : server.getLocalPort();
    }

    public void start() throws IOException {
        server = new ServerSocket(0, 128, InetAddress.getByName("127.0.0.1"));
        httpPool = java.util.concurrent.Executors.newCachedThreadPool();
        running = true;
        logger.info("GATEWAY", "LocalGateway started on 127.0.0.1:" + server.getLocalPort());
        acceptThread = new Thread(new Runnable() {
            public void run() {
                while (running) {
                    try {
                        final Socket s = server.accept();
                        httpPool.execute(new Runnable() {
                            public void run() { handle(s); }
                        });
                    } catch (IOException e) {
                        if (!running) break;
                    }
                }
            }
        }, "gw-accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    public void stop() {
        running = false;
        logger.info("GATEWAY", "LocalGateway stopping");
        try { if (server != null) server.close(); } catch (IOException ignored) {}
        if (httpPool != null) { try { httpPool.shutdownNow(); } catch (Exception ignored) {} }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream b = new ByteArrayOutputStream();
        int c;
        while ((c = in.read()) != -1) {
            if (c == '\n') return new String(b.toByteArray(), ASCII);
            if (c != '\r') b.write(c);
        }
        return b.size() == 0 ? null : new String(b.toByteArray(), ASCII);
    }

    private static byte[] readBody(InputStream in, int len) throws IOException {
        byte[] buf = new byte[len];
        int off = 0;
        while (off < len) {
            int n = in.read(buf, off, len - off);
            if (n < 0) break;
            off += n;
        }
        if (off == len) return buf;
        byte[] shortBuf = new byte[off];
        System.arraycopy(buf, 0, shortBuf, 0, off);
        return shortBuf;
    }

    private static Map<String, String> parseQuery(String rawQuery) {
        Map<String, String> map = new HashMap<String, String>();
        if (rawQuery == null || rawQuery.length() == 0) return map;
        String[] pairs = rawQuery.split("&");
        for (int i = 0; i < pairs.length; i++) {
            int eq = pairs[i].indexOf('=');
            try {
                if (eq > 0) {
                    String k = URLDecoder.decode(pairs[i].substring(0, eq), "UTF-8");
                    String v = URLDecoder.decode(pairs[i].substring(eq + 1), "UTF-8");
                    map.put(k, v);
                } else if (pairs[i].length() > 0) {
                    map.put(URLDecoder.decode(pairs[i], "UTF-8"), "");
                }
            } catch (Exception ignored) {}
        }
        return map;
    }

    private void handle(Socket s) {
        try {
            try { s.setSoTimeout(15000); } catch (Exception ignored) {}
            BufferedInputStream in = new BufferedInputStream(s.getInputStream());
            String first = readLine(in);
            if (first == null) return;
            String[] parts = first.split(" ");
            if (parts.length < 2) return;
            String method = parts[0].toUpperCase();
            String rawPath = parts[1];
            String path = rawPath;
            String rawQuery = "";
            int idx = rawPath.indexOf('?');
            if (idx >= 0) {
                path = rawPath.substring(0, idx);
                rawQuery = rawPath.substring(idx + 1);
            }
            int len = 0;
            String line;
            while ((line = readLine(in)) != null && !line.isEmpty()) {
                String low = line.toLowerCase();
                if (low.startsWith("content-length:")) {
                    try { len = Integer.parseInt(line.substring(15).trim()); } catch (NumberFormatException ignored) {}
                }
            }
            byte[] body = len > 0 ? readBody(in, len) : new byte[0];
            if ("POST".equals(method) && path.startsWith("/agents/") && path.endsWith("/chat_stream")) {
                try { s.setSoTimeout(0); } catch (Exception ignored) {}
                String aid = path.substring("/agents/".length(), path.length() - "/chat_stream".length());
                handleChatStream(s.getOutputStream(), aid, body);
                return;
            }
            if ("GET".equals(method) && path.startsWith("/agents/") && path.endsWith("/active_stream")) {
                try { s.setSoTimeout(0); } catch (Exception ignored) {}
                String aid = path.substring("/agents/".length(), path.length() - "/active_stream".length());
                Map<String, String> q = parseQuery(rawQuery);
                String sid = q.containsKey("sessionId") ? q.get("sessionId") : "";
                handleActiveStream(s.getOutputStream(), aid, sid);
                return;
            }
            Response resp = route(method, path, parseQuery(rawQuery), body);
            OutputStream os = s.getOutputStream();
            os.write(("HTTP/1.1 " + resp.code + " " + reason(resp.code) + "\r\n"
                    + "Content-Type: " + resp.type + "\r\n"
                    + "Content-Length: " + resp.body.length + "\r\n"
                    + "Cache-Control: no-store\r\n"
                    + "Connection: close\r\n\r\n").getBytes(ASCII));
            os.write(resp.body);
            os.flush();
        } catch (Exception e) {
            logger.error("GATEWAY", "Socket handling error", e);
        } finally {
            try { s.close(); } catch (IOException ignored) {}
        }
    }

    private static String reason(int code) {
        if (code == 200) return "OK";
        if (code == 201) return "Created";
        if (code == 400) return "Bad Request";
        if (code == 404) return "Not Found";
        if (code == 405) return "Method Not Allowed";
        if (code == 409) return "Conflict";
        return "Error";
    }

    private static final class Response {
        final int code;
        final String type;
        final byte[] body;
        Response(int code, String type, byte[] body) {
            this.code = code; this.type = type; this.body = body;
        }
    }

    private static Response json(int code, JSONObject o) {
        return new Response(code, "application/json; charset=utf-8", o.toString().getBytes(UTF8));
    }

    private static Response err(int code, String msg) {
        JSONObject o = new JSONObject();
        try { o.put("error", msg); } catch (JSONException ignored) {}
        return json(code, o);
    }

    private static Response okJson() {
        JSONObject o = new JSONObject();
        try { o.put("ok", true); } catch (JSONException ignored) {}
        return json(200, o);
    }

    private JSONObject parse(byte[] body) {
        try {
            String text = new String(body, UTF8);
            return new JSONObject(text.length() == 0 ? "{}" : text);
        } catch (Exception e) {
            return null;
        }
    }

    private static JSONObject publicAgent(JSONObject a) {
        JSONObject o = new JSONObject();
        try {
            o.put("id", a.optString("id", ""));
            o.put("name", a.optString("name", ""));
            o.put("setting", a.optString("setting", ""));
            if (a.optJSONObject("cardConfig") != null) o.put("cardConfig", a.optJSONObject("cardConfig"));
            if (a.optString("avatar", "").length() > 0) o.put("avatar", a.optString("avatar", ""));
            if (a.optString("firstMes", "").length() > 0) o.put("firstMes", a.optString("firstMes", ""));
            JSONArray m = a.optJSONArray("messages");
            o.put("count", m == null ? 0 : m.length());
            JSONArray ss = a.optJSONArray("sessions");
            JSONArray brief = new JSONArray();
            if (ss != null) {
                for (int i = 0; i < ss.length(); i++) {
                    JSONObject s = ss.optJSONObject(i);
                    if (s == null) continue;
                    JSONArray sm = s.optJSONArray("messages");
                    brief.put(new JSONObject()
                            .put("id", s.optString("id", ""))
                            .put("name", s.optString("name", "会话"))
                            .put("count", sm == null ? 0 : sm.length()));
                }
            }
            o.put("activeSessionId", a.optString("activeSessionId", "s1"));
            o.put("sessions", brief);
        } catch (JSONException ignored) {}
        return o;
    }

    private Response route(String method, String path, Map<String, String> query, byte[] body) {
        if ("/".equals(path) || "/index.html".equals(path)) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            return new Response(200, "text/html; charset=utf-8", page);
        }
        if ("GET".equals(method) && path.startsWith("/web/") && !path.contains("..")) {
            byte[] asset = assetProvider == null ? null : assetProvider.read(path.substring(1));
            if (asset == null) return err(404, "asset not found");
            String ct = path.endsWith(".css") ? "text/css; charset=utf-8"
                    : (path.endsWith(".js") ? "application/javascript; charset=utf-8"
                    : (path.endsWith(".jpg") || path.endsWith(".jpeg") ? "image/jpeg"
                    : (path.endsWith(".png") ? "image/png"
                    : (path.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream"))));
            return new Response(200, ct, asset);
        }
        if ("/health".equals(path)) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            JSONObject o = new JSONObject();
            try {
                o.put("ok", true)
                 .put("model", settings.model())
                 .put("kernel", KERNEL_VERSION);
            } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("/runtime/info".equals(path)) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            JSONObject o = new JSONObject();
            try {
                o.put("kernelVersion", KERNEL_VERSION)
                 .put("architecture", "helper-java-core")
                 .put("toolsCount", toolRegistry.count())
                 .put("pluginsCount", pluginManager.count())
                 .put("enabledPluginsCount", pluginManager.enabledCount())
                 .put("memoriesCount", memoryStore.count())
                 .put("promptHooks", promptEngine.hookCount())
                 .put("logEntries", logger.count())
                 .put("sandboxDir", workspaceFs.root().getAbsolutePath())
                 .put("promptOverridden", configStore.hasPromptOverride());
            } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("/logs".equals(path)) return logsRoute(method, query);
        if ("/backup".equals(path)) return backupRoute(method, body);
        if ("/workspace/files".equals(path)) return workspaceFilesRoute(method, query);
        if ("/workspace/file".equals(path)) return workspaceFileItemRoute(method, query);
        if ("/memory".equals(path)) return memoryRoute(method, null, body);
        if (path.startsWith("/memory/")) return memoryRoute(method, path.substring("/memory/".length()), body);
        if ("/worldbooks".equals(path)) return worldbooksRoute(method, null, body);
        if (path.startsWith("/worldbooks/")) return worldbooksRoute(method, path.substring("/worldbooks/".length()), body);
        if ("/prompt_inserts".equals(path)) return promptInsertsRoute(method, null, body);
        if (path.startsWith("/prompt_inserts/")) return promptInsertsRoute(method, path.substring("/prompt_inserts/".length()), body);
        if ("/presets".equals(path)) return presetsRoute(method, null, body);
        if (path.startsWith("/presets/")) return presetsRoute(method, path.substring("/presets/".length()), body);
        if ("/attachments".equals(path)) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            JSONObject o = new JSONObject();
            try { o.put("items", attachmentManager.recentList()); } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("/settings".equals(path)) {
            if ("GET".equals(method)) return json(200, settings.publicJson());
            if ("PUT".equals(method)) {
                JSONObject data = parse(body);
                if (data == null) return err(400, "bad json");
                String url = data.optString("baseUrl", "");
                String key = data.optString("apiKey", "");
                if (key.length() == 0) key = settings.apiKey();
                settings.update(url, key, data.optString("model", ""));
                return json(200, settings.publicJson());
            }
            return err(405, "method not allowed");
        }
        if ("/channels/probe".equals(path)) return probeModels(method, body);
        if ("/channels".equals(path)) return channelsRoute(method, null, body);
        if (path.startsWith("/channels/")) return channelsRoute(method, path.substring("/channels/".length()), body);
        if ("/skills".equals(path)) return skillsRoute(method, null, body);
        if (path.startsWith("/skills/")) return skillsRoute(method, path.substring("/skills/".length()), body);
        if ("/prefs".equals(path)) return prefsRoute(method, body);
        if ("/prompt_preview".equals(path)) return promptPreview(method, body);
        if ("/prompt_last".equals(path)) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            JSONObject snap = this.lastRealRequest;
            try {
                if (snap == null) return json(200, new JSONObject().put("hasData", false));
                return json(200, new JSONObject().put("hasData", true).put("payload", snap));
            } catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("/prompt_log".equals(path)) return promptLog(method);
        if ("/profile".equals(path)) return profileRoute(method, body);
        if ("/prompt_override".equals(path)) return promptOverrideRoute(method, body);
        if ("/providers".equals(path)) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            JSONObject o = new JSONObject();
            try { o.put("providers", Providers.list()); } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("/plugins".equals(path)) return pluginsRoute(method, null, body);
        if (path.startsWith("/plugins/")) return pluginsRoute(method, path.substring("/plugins/".length()), body);
        if ("/tools/permissions".equals(path)) {
            return toolPermissionsRoute(method, body);
        }
        if ("/tools".equals(path)) {
            if ("GET".equals(method)) {
                JSONObject o = new JSONObject();
                try { o.put("tools", toolRegistry.listJson()); } catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("POST".equals(method)) {
                JSONObject d = parse(body);
                if (d == null) return err(400, "bad json");
                String toolId = d.optString("id", "");
                if (toolId.length() == 0) return err(400, "tool id required");
                JSONObject args = d.optJSONObject("args");
                return json(200, toolRegistry.execute(toolId, args));
            }
            return err(405, "method not allowed");
        }
        if ("/about".equals(path)) {
            JSONObject o = new JSONObject();
            try {
                o.put("version", KERNEL_VERSION)
                 .put("kernelVersion", KERNEL_VERSION)
                 .put("author", "子兮")
                 .put("projectUrl", "https://github.com/asd11288k/helper2");
            } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("/chat".equals(path)) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            JSONObject data = parse(body);
            if (data == null) return err(400, "bad json");
            String prompt = data.optString("prompt", "").trim();
            if (prompt.length() == 0) return err(400, "prompt required");
            JSONObject o = new JSONObject();
            try {
                if (!settings.isConfigured()) {
                    o.put("answer", "未配置上游：请先在设置里填写 Base URL、API Key 和模型名");
                    o.put("history", new JSONArray());
                } else {
                    JSONArray hist = data.optJSONArray("history");
                    if (hist == null) hist = new JSONArray();
                    String answer = OpenAiClient.chat(settings.baseUrl(), settings.apiKey(),
                            settings.model(), prompt, hist, "");
                    o.put("answer", answer).put("history", hist);
                }
            } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("/agents".equals(path)) {
            if ("GET".equals(method)) {
                JSONObject o = new JSONObject();
                try { o.put("agents", listAgents()); } catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("POST".equals(method)) {
                JSONObject data = parse(body);
                if (data == null) return err(400, "bad json");
                String name = data.optString("name", "").trim();
                if (name.length() == 0) return err(400, "name required");
                String setting = data.optString("setting", "").trim();
                synchronized (store) {
                    if (store.nameExists(name, null)) return err(409, "name exists");
                    try {
                        JSONObject a = store.create(name, setting);
                String avatar = data.optString("avatar", "").trim();
                if (a != null && avatar.length() > 0) store.setAvatar(a.optString("id", ""), avatar);
                String firstMes = data.optString("firstMes", "").trim();
                if (a != null && firstMes.length() > 0) {
                    store.setFirstMes(a.optString("id", ""), firstMes);
                    store.appendMessage(a.optString("id", ""), "", "assistant", firstMes);
                }
                        JSONObject o = new JSONObject();
                        o.put("agent", publicAgent(a));
                        return json(201, o);
                    } catch (JSONException e) { return err(400, "create failed"); }
                }
            }
            return err(405, "method not allowed");
        }
        if ("PUT".equals(method) && "/agents/reorder".equals(path)) {
            JSONObject b = parse(body);
            JSONArray ids = b == null ? null : b.optJSONArray("ids");
            boolean ok;
            synchronized (store) { ok = store.reorderAgents(ids); }
            try { return json(ok ? 200 : 400, new JSONObject().put("ok", ok)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("GET".equals(method) && path.startsWith("/agents/") && path.endsWith("/tables")) {
            String aid = path.substring("/agents/".length(), path.length() - "/tables".length());
            String sid = query == null ? "" : (query.get("sessionId") == null ? "" : query.get("sessionId"));
            JSONObject o = new JSONObject();
            try { o.put("tables", memoryTableStore.getTables(aid, sid)); } catch (JSONException ignored) {}
            return json(200, o);
        }
        if (path.startsWith("/agents/")) {
            return agentsItemRoute(method, path.substring("/agents/".length()), query, body);
        }
        return err(404, "not found");
    }

    private Response pluginsRoute(String method, String rest, byte[] body) {
        if (rest == null || rest.length() == 0) {
            if ("GET".equals(method)) {
                JSONObject o = new JSONObject();
                try { o.put("plugins", pluginManager.listJson()); } catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("POST".equals(method)) {
                JSONObject d = parse(body);
                if (d == null) return err(400, "bad json");
                if (d.optString("name", "").trim().length() == 0) return err(400, "name required");
                PluginDefinition p = pluginManager.create(d);
                pluginManager.syncToKernel(promptEngine, toolRegistry);
                JSONObject o = new JSONObject();
                try { o.put("plugin", p.toJson()); } catch (JSONException ignored) {}
                return json(201, o);
            }
            return err(405, "method not allowed");
        }
        if (rest.endsWith("/enable")) {
            if (!"PUT".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/enable".length());
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            PluginDefinition p = pluginManager.setEnabled(id, d.optBoolean("enabled", true));
            if (p == null) return err(404, "plugin not found");
            pluginManager.syncToKernel(promptEngine, toolRegistry);
            JSONObject o = new JSONObject();
            try { o.put("plugin", p.toJson()); } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            PluginDefinition p = pluginManager.update(rest, d);
            if (p == null) return err(404, "plugin not found");
            pluginManager.syncToKernel(promptEngine, toolRegistry);
            JSONObject o = new JSONObject();
            try { o.put("plugin", p.toJson()); } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("DELETE".equals(method)) {
            if (!pluginManager.delete(rest)) return err(404, "plugin not found");
            pluginManager.syncToKernel(promptEngine, toolRegistry);
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response toolPermissionsRoute(String method, byte[] body) {
        if ("GET".equals(method)) {
            JSONObject o = new JSONObject();
            try { o.put("tools", toolRegistry.listJson()); } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            String id = d.optString("id", "").trim();
            String perm = d.optString("permission", "auto").trim();
            if (id.length() == 0) return err(400, "id required");
            toolRegistry.setPermission(id, perm);
            JSONObject o = new JSONObject();
            try { o.put("ok", true).put("id", id).put("permission", toolRegistry.permissionOf(id)); }
            catch (JSONException ignored) {}
            return json(200, o);
        }
        return err(405, "method not allowed");
    }

    private void writeSseEvent(OutputStream os, String event, JSONObject data) {
        try {
            String frame = "event: " + event + "\ndata: " + data.toString() + "\n\n";
            os.write(frame.getBytes(UTF8));
            os.flush();
        } catch (Exception ignored) {}
    }

    private static String jobKey(String agentId, String sessionId) {
        return (agentId == null ? "" : agentId) + "::" + (sessionId == null ? "" : sessionId);
    }

    private ChatJob findChatJob(String agentId, String sessionId) {
        String key = jobKey(agentId, sessionId);
        ChatJob job = chatJobs.get(key);
        if (job != null) return job;
        String prefix = (agentId == null ? "" : agentId) + "::";
        ChatJob latestDone = null;
        long now = System.currentTimeMillis();
        for (ChatJob j : chatJobs.values()) {
            if (j == null || !j.key.startsWith(prefix)) continue;
            if ("running".equals(j.status)) return j;
            if (j.finishedAt > 0 && (now - j.finishedAt) < 120000L) {
                if (latestDone == null || j.finishedAt > latestDone.finishedAt) latestDone = j;
            }
        }
        return latestDone;
    }

    private int countRunningJobs() {
        int n = 0;
        for (ChatJob j : chatJobs.values()) {
            if (j != null && "running".equals(j.status)) n++;
        }
        return n;
    }

    private void notifyActiveJobsChanged() {
        long now = System.currentTimeMillis();
        for (java.util.Iterator<java.util.Map.Entry<String, ChatJob>> it = chatJobs.entrySet().iterator(); it.hasNext(); ) {
            ChatJob j = it.next().getValue();
            if (j != null && !"running".equals(j.status) && j.finishedAt > 0 && (now - j.finishedAt) > 600000L) {
                it.remove();
            }
        }
        BackgroundHost h = this.backgroundHost;
        if (h != null) {
            try { h.onActiveJobsChanged(countRunningJobs()); } catch (Throwable ignored) {}
        }
    }

    private final class ChatJob {
        final String key;
        final String agentId;
        final String sessionId;
        volatile String agentName = "小助手";
        volatile String status = "running";
        volatile String statusText = "正在思考…";
        final StringBuilder thinkBuf = new StringBuilder();
        final StringBuilder answerBuf = new StringBuilder();
        final JSONArray toolTrace = new JSONArray();
        volatile JSONObject donePayload = null;
        volatile Thread workerThread = null;
        volatile boolean cancelled = false;
        final long startedAt = System.currentTimeMillis();
        volatile long finishedAt = 0;
        final java.util.List<OutputStream> listeners = new java.util.concurrent.CopyOnWriteArrayList<OutputStream>();

        ChatJob(String agentId, String sessionId, String agentName) {
            this.agentId = agentId;
            this.sessionId = sessionId == null ? "" : sessionId;
            this.key = jobKey(agentId, this.sessionId);
            if (agentName != null && agentName.length() > 0) this.agentName = agentName;
        }

        void requestCancel() {
            this.cancelled = true;
            Thread t = this.workerThread;
            if (t != null) {
                try { com.helper.app.core.llm.OperitLlmClient.abortThreadConnection(t.getId()); } catch (Throwable ignored) {}
                try { t.interrupt(); } catch (Throwable ignored) {}
            }
        }

        private boolean sendFrame(OutputStream out, String event, JSONObject data) {
            try {
                String frame = "event: " + event + "\ndata: " + data.toString() + "\n\n";
                synchronized (out) {
                    out.write(frame.getBytes(UTF8));
                    out.flush();
                }
                return true;
            } catch (Exception e) {
                listeners.remove(out);
                return false;
            }
        }

        synchronized void onStatus(String text) {
            if (cancelled) return;
            statusText = text == null ? "" : text;
            JSONObject o = new JSONObject();
            try { o.put("text", statusText); } catch (JSONException ignored) {}
            for (OutputStream out : listeners) sendFrame(out, "status", o);
        }

        synchronized void onThink(String chunk) {
            if (cancelled || chunk == null || chunk.length() == 0) return;
            thinkBuf.append(chunk);
            JSONObject o = new JSONObject();
            try { o.put("text", chunk); } catch (JSONException ignored) {}
            for (OutputStream out : listeners) sendFrame(out, "think", o);
        }

        synchronized void onDelta(String chunk) {
            if (cancelled || chunk == null || chunk.length() == 0) return;
            answerBuf.append(chunk);
            JSONObject o = new JSONObject();
            try { o.put("text", chunk); } catch (JSONException ignored) {}
            for (OutputStream out : listeners) sendFrame(out, "delta", o);
        }

        synchronized void onTool(JSONObject toolEvent) {
            if (cancelled || toolEvent == null) return;
            toolTrace.put(toolEvent);
            for (OutputStream out : listeners) sendFrame(out, "tool", toolEvent);
        }

        synchronized void finish(JSONObject done, boolean failed) {
            this.donePayload = done;
            this.status = cancelled ? "cancelled" : (failed ? "error" : "done");
            this.finishedAt = System.currentTimeMillis();
            if (done != null) {
                for (OutputStream out : listeners) sendFrame(out, "done", done);
            }
            notifyAll();
        }

        synchronized boolean attachAndReplay(OutputStream out) {
            if (statusText != null && statusText.length() > 0) {
                JSONObject o = new JSONObject();
                try { o.put("text", statusText); } catch (JSONException ignored) {}
                if (!sendFrame(out, "status", o)) return false;
            }
            if (thinkBuf.length() > 0) {
                JSONObject o = new JSONObject();
                try { o.put("text", thinkBuf.toString()); } catch (JSONException ignored) {}
                if (!sendFrame(out, "think", o)) return false;
            }
            if (answerBuf.length() > 0) {
                JSONObject o = new JSONObject();
                try { o.put("text", answerBuf.toString()); } catch (JSONException ignored) {}
                if (!sendFrame(out, "delta", o)) return false;
            }
            for (int i = 0; i < toolTrace.length(); i++) {
                JSONObject te = toolTrace.optJSONObject(i);
                if (te != null && !sendFrame(out, "tool", te)) return false;
            }
            if (!"running".equals(status)) {
                if (donePayload != null) sendFrame(out, "done", donePayload);
                return false;
            }
            listeners.add(out);
            return true;
        }

        void detach(OutputStream out) {
            listeners.remove(out);
        }

        boolean hasActiveListener() {
            return !listeners.isEmpty();
        }

        synchronized JSONObject toSnapshotJson() {
            JSONObject o = new JSONObject();
            try {
                o.put("active", "running".equals(status))
                 .put("status", status)
                 .put("statusText", statusText)
                 .put("think", thinkBuf.toString())
                 .put("answer", answerBuf.toString())
                 .put("toolCalls", toolTrace)
                 .put("startedAt", startedAt)
                 .put("finishedAt", finishedAt);
                if (donePayload != null) o.put("donePayload", donePayload);
            } catch (JSONException ignored) {}
            return o;
        }
    }

    private void awaitStreamListener(ChatJob job, OutputStream os) {
        try {
            if (!job.attachAndReplay(os)) return;
            while ("running".equals(job.status) && job.listeners.contains(os)) {
                synchronized (job) {
                    if (!"running".equals(job.status) || !job.listeners.contains(os)) break;
                    try { job.wait(15000L); } catch (InterruptedException ie) { break; }
                }
                if ("running".equals(job.status) && job.listeners.contains(os)) {
                    try {
                        synchronized (os) {
                            os.write(": keepalive\n\n".getBytes(ASCII));
                            os.flush();
                        }
                    } catch (Exception broken) {
                        job.detach(os);
                        break;
                    }
                }
            }
        } finally {
            job.detach(os);
        }
    }

    private void handleActiveStream(final OutputStream os, String id, String sessionId) {
        try {
            os.write(("HTTP/1.1 200 OK\r\n"
                    + "Content-Type: text/event-stream; charset=utf-8\r\n"
                    + "Cache-Control: no-cache\r\n"
                    + "Connection: close\r\n\r\n").getBytes(ASCII));
            os.flush();
        } catch (Exception e) { return; }
        ChatJob job = findChatJob(id, sessionId);
        if (job == null) {
            try { writeSseEvent(os, "done", new JSONObject().put("idle", true)); } catch (JSONException ignored) {}
            return;
        }
        awaitStreamListener(job, os);
    }

    private void handleChatStream(final OutputStream os, final String id, byte[] body) {
        try {
            os.write(("HTTP/1.1 200 OK\r\n"
                    + "Content-Type: text/event-stream; charset=utf-8\r\n"
                    + "Cache-Control: no-cache\r\n"
                    + "Connection: close\r\n\r\n").getBytes(ASCII));
            os.flush();
        } catch (Exception e) { return; }

        final long t0 = System.currentTimeMillis();
        JSONObject data = parse(body);
        if (data == null) {
            try { writeSseEvent(os, "error", new JSONObject().put("error", "bad json")); } catch (JSONException ignored) {}
            return;
        }
        String prompt = data.optString("prompt", "").trim();
        final JSONArray images = attachmentManager.inspectAndNormalizeImages(data.optJSONArray("images"));
        if (prompt.length() == 0 && images != null && images.length() > 0) {
            prompt = "请仔细查看我附带的图片，说明图片内容并回答可能的问题。";
        }
        if (prompt.length() == 0) {
            try { writeSseEvent(os, "error", new JSONObject().put("error", "prompt required")); } catch (JSONException ignored) {}
            return;
        }

        final String channelId = data.optString("channelId", "");
        final String rPresetMain = data.optString("renderedPresetMain", "");
        final java.util.List<JSONObject> rPresetDepth;
        JSONArray rPresetDepthArr = data.optJSONArray("renderedPresetDepth");
        if (rPresetDepthArr != null && rPresetDepthArr.length() > 0) {
            java.util.List<JSONObject> rList = new java.util.ArrayList<JSONObject>();
            for (int ri = 0; ri < rPresetDepthArr.length(); ri++) {
                JSONObject ro = rPresetDepthArr.optJSONObject(ri);
                if (ro != null) rList.add(ro);
            }
            rPresetDepth = rList;
        } else {
            rPresetDepth = null;
        }
        final String model = data.optString("model", "");
        final String sessionId = data.optString("sessionId", "");
        JSONArray activeSkillNames = data.optJSONArray("skills");
        String sp = "";
        if (skills != null) {
            if (activeSkillNames != null && activeSkillNames.length() > 0) sp = skills.promptForNames(activeSkillNames);
            if (sp.length() == 0) sp = skills.promptFor(prompt);
        }
        final String skillPrompt = sp;
        JSONObject prefs = configStore.readPrefsJson();
        final String effort = normalizeEffort(data.optString("reasoningEffort", prefs.optString("reasoningEffort", "high")));
        final boolean paramOn = configStore.prefBoolean("reasoningParamOn", false);
        OpenAiClient.setReasoningEffort(paramOn ? effort : "");

        JSONObject snapshot;
        synchronized (store) {
            JSONObject a = store.find(id);
            if (a == null) {
                try { writeSseEvent(os, "error", new JSONObject().put("error", "agent not found")); } catch (JSONException ignored) {}
                return;
            }
            JSONObject s1 = store.findSession(id, sessionId);
            JSONArray m = s1 == null ? new JSONArray() : s1.optJSONArray("messages");
            JSONArray copy = new JSONArray();
            if (m != null) for (int i = 0; i < m.length(); i++) copy.put(m.opt(i));
            snapshot = new JSONObject();
            try {
                snapshot.put("messages", copy);
                snapshot.put("setting", a.optString("setting", ""));
                snapshot.put("name", a.optString("name", "小助手"));
            } catch (JSONException ignored) {}
        }

        final String agentName = snapshot.optString("name", "小助手");
        final String setting = snapshot.optString("setting", "");
        final String finalPrompt = prompt;
        final String upPrompt = stripZeroWidth(prompt);

        final ChatJob job = new ChatJob(id, sessionId, agentName);
        ChatJob prevJob = chatJobs.put(job.key, job);
        if (prevJob != null && "running".equals(prevJob.status)) {
            prevJob.requestCancel();
        }
        notifyActiveJobsChanged();

        final JSONObject initSnapshot = snapshot;
        Thread worker = new Thread(new Runnable() {
            public void run() {
                try {
                    int autoCompressedCount = 0;
                    if (configStore.prefBoolean("autoCompressOn", true)) {
                        int thresholdRounds = Math.max(2, configStore.readPrefsJson().optInt("compressRounds", 20));
                        JSONArray curMsgs = initSnapshot.optJSONArray("messages");
                        int curLen = curMsgs == null ? 0 : curMsgs.length();
                        if (curLen >= thresholdRounds * 2 && curLen >= 6) {
                            int cCount = Math.max(2, curLen - 4);
                            job.onStatus("正在自动压缩早期上下文…");
                            String autoSummary = summarizeMessagesWithLlm(curMsgs, cCount);
                            boolean applied = false;
                            synchronized (store) {
                                applied = store.applyCompression(id, sessionId, cCount, autoSummary);
                                if (applied) {
                                    JSONObject sAfter = store.findSession(id, sessionId);
                                    JSONArray mAfter = sAfter == null ? null : sAfter.optJSONArray("messages");
                                    if (mAfter != null) {
                                        JSONArray freshCopy = new JSONArray();
                                        for (int i = 0; i < mAfter.length(); i++) freshCopy.put(mAfter.opt(i));
                                        try { initSnapshot.put("messages", freshCopy); } catch (JSONException ignored) {}
                                    }
                                }
                            }
                            if (applied) autoCompressedCount = cCount;
                        }
                    }
                    synchronized (store) {
                        store.appendMessage(id, sessionId, "user", finalPrompt);
                    }

                    final JSONArray hist = ContextManager.prepareHistory(initSnapshot.optJSONArray("messages"), ContextManager.DEFAULT_MAX_HISTORY_CHARS, 0);
                    String effectiveChannel = (channelId.length() == 0) ? (channels == null ? "builtin" : channels.defaultId()) : channelId;
                    String effectiveModel = model;
                    if (effectiveModel.length() == 0 && channels != null) {
                        JSONObject c = channels.find(effectiveChannel);
                        if (c != null) effectiveModel = c.optString("model", "");
                    }
                    configStore.rememberLastChannel(effectiveChannel, effectiveModel);

                    String attachSummary = attachmentManager.summaryForPrompt(images);
                    String recalledMem = memoryStore.recallForPrompt(upPrompt, 3);

                    final SystemPromptEngine.AssemblyResult assembled;
                    final String protocol;
                    final JSONArray histWithDepth;
                    final JSONArray hitWbs;
                    synchronized (promptAssembleLock) {
                        pendingRenderedPresetMain = rPresetMain.length() > 0 ? rPresetMain : null;
                        pendingRenderedPresetDepth = rPresetDepth;
                        PromptContext pctx = buildPromptContext(
                                id, agentName, setting, sessionId, effectiveChannel, effectiveModel,
                                skillPrompt, attachSummary, recalledMem, effort, paramOn, upPrompt);
                        assembled = promptEngine.assemble(pctx);
                        protocol = pctx.protocol;
                        histWithDepth = RoleResourceStore.applyDepthInjections(hist, lastDepthWorldbooks);
                        hitWbs = lastHitWorldbooks;
                        pendingRenderedPresetMain = null;
                        pendingRenderedPresetDepth = null;
                    }
                    JSONArray reqViewAll = ProtocolViewBuilder.buildMessagesView(protocol, assembled.systemText, histWithDepth, upPrompt);
                    try {
                        JSONObject realSnap = new JSONObject();
                        realSnap.put("ts", System.currentTimeMillis());
                        realSnap.put("protocol", protocol);
                        realSnap.put("channel", effectiveChannel);
                        realSnap.put("model", effectiveModel);
                        realSnap.put("reasoningEffort", paramOn ? effort : "");
                        realSnap.put("system", assembled.systemText);
                        realSnap.put("messages", reqViewAll);
                        realSnap.put("tools", com.helper.app.core.llm.OperitLlmClient.buildOpenAiTools(toolRegistry.listJson()));
                        realSnap.put("segments", assembled.segmentsJson);
                        realSnap.put("prompt", upPrompt);
                        lastRealRequest = realSnap;
                    } catch (Exception ignored) {}
                    if (configStore.prefBoolean("promptHistoryOn", false)) {
                        promptAudit.record(sessionId, protocol, assembled.systemText, assembled.segmentsJson,
                                reqViewAll, setting, upPrompt, hist, effectiveChannel, effectiveModel);
                    }

                    final JSONArray jobToolTrace = new JSONArray();
                    boolean loopOn = configStore.prefBoolean("agentLoop", true);
                    String answer;
                    final OperitAgentExecutor jobExecutor = new OperitAgentExecutor(toolRegistry, toolOutputGuard, logger);

                    OperitAgentExecutor.EventSink sink = new OperitAgentExecutor.EventSink() {
                        public void onStatus(String message) { job.onStatus(message); }
                        public void onThink(String chunk) { job.onThink(chunk); }
                        public void onDelta(String chunk) { job.onDelta(chunk); }
                        public void onToolEvent(JSONObject toolEvent) { job.onTool(toolEvent); }
                    };

                    if ("openai".equals(protocol)) {
                        String baseUrl = "", apiKey = "", chosenModel = effectiveModel, chErr = null;
                        if (channels == null) {
                            baseUrl = settings.baseUrl(); apiKey = settings.apiKey(); chosenModel = settings.model();
                        } else {
                            JSONObject ch = channels.find(effectiveChannel);
                            if (ch == null) chErr = "未配置上游：所选渠道不存在，请到设置里重新选择";
                            else if (!ch.optBoolean("enabled", true)) chErr = "未配置上游：该渠道已停用";
                            else {
                                baseUrl = ch.optString("baseUrl", "");
                                apiKey = ch.optString("apiKey", "");
                                chosenModel = pickChannelModel(ch, model);
                            }
                        }
                        if (chErr != null) answer = chErr;
                        else if (baseUrl.length() == 0 || chosenModel == null || chosenModel.length() == 0) {
                            answer = "未配置上游：请在设置里补全该渠道的 Base URL 和模型名";
                        } else {
                            String llmUserPrompt = (skillPrompt != null && skillPrompt.trim().length() > 0)
                                    ? ("【系统已加载用户本轮激活的技能定义，请严格遵循】\n" + skillPrompt.trim() + "\n\n【用户消息】\n" + upPrompt)
                                    : upPrompt;
                            answer = jobExecutor.runOpenAiNative(
                                    baseUrl, apiKey, chosenModel,
                                    assembled.systemText, histWithDepth, llmUserPrompt, images,
                                    paramOn ? effort : "", loopOn, jobToolTrace, sink);
                        }
                    } else {
                        sink.onStatus("正在思考…");
                        if (loopOn) {
                            answer = agentRuntime.run(upPrompt, new AgentRuntime.UpstreamInvoker() {
                                public String invoke(String p, JSONArray extra) {
                                    return callUpstreamWithSystem(channelId, p, hist, assembled.systemText, model, images, extra);
                                }
                            }, jobToolTrace);
                        } else {
                            answer = routeChatWithSystem(channelId, upPrompt, hist, assembled.systemText, model, images);
                        }
                        if (!isFailureAnswer(answer)) sink.onDelta(answer);
                    }

                    if (job.cancelled) {
                        JSONObject cDone = new JSONObject();
                        try { cDone.put("cancelled", true); } catch (JSONException ignored) {}
                        job.finish(cDone, false);
                        return;
                    }

                    boolean failed = isFailureAnswer(answer);
                    long elapsedMs = failed ? 0 : (System.currentTimeMillis() - t0);
                    int pTok = 0, cTok = 0, tTok = 0;
                    boolean uExact = false;
                    if (!failed) {
                        if (jobExecutor.lastUsageExact) {
                            pTok = jobExecutor.lastPromptTokens;
                            cTok = jobExecutor.lastCompletionTokens;
                            tTok = jobExecutor.lastTotalTokens > 0 ? jobExecutor.lastTotalTokens : (pTok + cTok);
                            uExact = true;
                        } else {
                            pTok = com.helper.app.core.log.PromptAuditStore.estimateTokens(assembled.systemText, upPrompt, hist);
                            cTok = com.helper.app.core.log.PromptAuditStore.estimateTextTokens(answer);
                            tTok = pTok + cTok;
                        }
                        if (configStore.prefBoolean("promptHistoryOn", false)) {
                            promptAudit.updateLastTokens(sessionId, pTok, cTok, tTok, uExact);
                        }
                    }
                    JSONObject done = new JSONObject();
                    try {
                        done.put("answer", answer).put("elapsedMs", elapsedMs)
                            .put("promptTokens", pTok).put("completionTokens", cTok)
                            .put("totalTokens", tTok).put("usageExact", uExact);
                        synchronized (store) {
                            if (!failed) {
                                store.appendMessage(id, sessionId, "assistant", answer, elapsedMs, jobToolTrace, pTok, cTok, tTok);
                                maybeAutoTitleSession(id, sessionId, upPrompt);
                            }
                            JSONObject a2 = store.find(id);
                            if (a2 != null) done.put("agent", publicAgent(a2));
                        }
                        if (jobToolTrace.length() > 0) done.put("toolCalls", jobToolTrace);
                        if (hitWbs != null && hitWbs.length() > 0) done.put("hitWorldbooks", hitWbs);
                        if (autoCompressedCount > 0) done.put("autoCompressedCount", autoCompressedCount);
                    } catch (JSONException ignored) {}

                    boolean hasViewer = job.hasActiveListener();
                    job.finish(done, failed);
                    BackgroundHost bh = backgroundHost;
                    if (bh != null) {
                        boolean notifyOn = configStore.prefBoolean("replyNotifyOn", true);
                        String preview = answer == null ? "" : answer.replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
                        try { bh.onReplyFinished(id, agentName, preview, failed, notifyOn, hasViewer); } catch (Throwable ignored) {}
                    }
                } catch (Throwable ex) {
                    logger.error("GATEWAY", "Background chat job error", ex);
                    JSONObject errDone = new JSONObject();
                    try { errDone.put("answer", "生成出错：" + ex.getMessage()).put("elapsedMs", 0); } catch (JSONException ignored) {}
                    job.finish(errDone, true);
                } finally {
                    notifyActiveJobsChanged();
                }
            }
        }, "helper-chat-" + id);
        job.workerThread = worker;
        worker.start();

        awaitStreamListener(job, os);
    }

    /** 首轮对话自动生成简洁会话标题（仅当会话仍为默认名称时触发）。 */
    private void maybeAutoTitleSession(String agentId, String sessionId, String userPrompt) {
        try {
            JSONObject s = store.findSession(agentId, sessionId);
            if (s == null) return;
            String curName = s.optString("name", "").trim();
            boolean isDefault = curName.length() == 0 || "会话".equals(curName) || "新会话".equals(curName)
                    || curName.matches("^会话\\s*\\d+$");
            if (!isDefault) return;
            String clean = userPrompt == null ? "" : userPrompt.replaceAll("\\s+", " ").trim();
            if (clean.length() < 2) return;
            String title = clean.length() > 12 ? clean.substring(0, 12) + "…" : clean;
            store.renameSession(agentId, s.optString("id", sessionId), title);
        } catch (Exception ignored) {}
    }

    private Response memorizeSession(String aid, String sid) {
        JSONObject out = summaryService.memorizeSession(aid, sid);
        int code = out.optInt("_code", 200);
        out.remove("_code");
        return json(code, out);
    }

    private String summarizeMessagesWithLlm(JSONArray msgs, int compressCount) {
        return summaryService.summarizeMessagesWithLlm(msgs, compressCount);
    }

    private Response compressSession(String aid, String sid) {
        JSONObject out = summaryService.compressSession(aid, sid);
        int code = out.optInt("_code", 200);
        out.remove("_code");
        return json(code, out);
    }

    private Response workspaceFilesRoute(String method, Map<String, String> query) {
        if (!"GET".equals(method)) return err(405, "method not allowed");
        try {
            return json(200, workspaceFs.listFiles(query.get("dir")));
        } catch (Exception e) {
            return err(400, e.getMessage());
        }
    }

    private Response workspaceFileItemRoute(String method, Map<String, String> query) {
        String p = query.get("path");
        if (p == null || p.trim().length() == 0) return err(400, "path required");
        try {
            if ("GET".equals(method)) return json(200, workspaceFs.readFile(p, 1, 300));
            if ("DELETE".equals(method)) return json(200, workspaceFs.deleteFile(p));
            return err(405, "method not allowed");
        } catch (Exception e) {
            return err(400, e.getMessage());
        }
    }

    private Response worldbooksRoute(String method, String rest, byte[] body) {
        if ("GET".equals(method) && (rest == null || rest.length() == 0)) {
            try { return json(200, new JSONObject().put("worldbooks", roleResources.listWorldbooks())); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("POST".equals(method) && "upsert_entry".equals(rest)) {
            JSONObject d = parse(body);
            JSONObject wb = roleResources.upsertWorldbookEntry(d);
            if (wb == null) return err(400, "invalid worldbook entry");
            String aid = d == null ? "" : d.optString("boundAgentId", "").trim();
            if (aid.length() > 0) {
                synchronized (store) {
                    JSONObject ag = store.find(aid);
                    if (ag != null) {
                        JSONObject cfg = ag.optJSONObject("cardConfig");
                        JSONObject nextCfg = cfg == null ? new JSONObject() : parse(cfg.toString().getBytes(UTF8));
                        if (nextCfg == null) nextCfg = new JSONObject();
                        JSONArray ids = nextCfg.optJSONArray("worldbookIds");
                        if (ids == null) ids = new JSONArray();
                        String wbId = wb.optString("id", "");
                        boolean has = false;
                        for (int k = 0; k < ids.length(); k++) {
                            if (wbId.equals(ids.optString(k, ""))) { has = true; break; }
                        }
                        if (!has && wbId.length() > 0) {
                            ids.put(wbId);
                            try { nextCfg.put("worldbookIds", ids); } catch (JSONException ignored) {}
                            store.updateCardConfig(aid, nextCfg);
                        }
                    }
                }
            }
            try { return json(200, new JSONObject().put("ok", true).put("worldbook", wb)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("POST".equals(method) && (rest == null || rest.length() == 0)) {
            JSONObject d = parse(body);
            JSONObject wb = roleResources.createWorldbook(d);
            if (wb == null) return err(400, "name or content required");
            try { return json(200, new JSONObject().put("ok", true).put("worldbook", wb)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("PUT".equals(method) && rest != null && rest.length() > 0) {
            JSONObject wb = roleResources.updateWorldbook(rest, parse(body));
            if (wb == null) return err(404, "worldbook not found");
            try { return json(200, new JSONObject().put("ok", true).put("worldbook", wb)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("DELETE".equals(method) && rest != null && rest.length() > 0) {
            if (!roleResources.deleteWorldbook(rest)) return err(404, "worldbook not found");
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response promptInsertsRoute(String method, String rest, byte[] body) {
        if ("GET".equals(method) && (rest == null || rest.length() == 0)) {
            try { return json(200, new JSONObject().put("promptInserts", roleResources.listPromptInserts())); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("POST".equals(method) && (rest == null || rest.length() == 0)) {
            JSONObject pi = roleResources.createPromptInsert(parse(body));
            if (pi == null) return err(400, "name or content required");
            try { return json(200, new JSONObject().put("ok", true).put("promptInsert", pi)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("PUT".equals(method) && rest != null && rest.length() > 0) {
            JSONObject pi = roleResources.updatePromptInsert(rest, parse(body));
            if (pi == null) return err(404, "promptInsert not found");
            try { return json(200, new JSONObject().put("ok", true).put("promptInsert", pi)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("DELETE".equals(method) && rest != null && rest.length() > 0) {
            if (!roleResources.deletePromptInsert(rest)) return err(404, "promptInsert not found");
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response presetsRoute(String method, String rest, byte[] body) {
        if ("GET".equals(method) && (rest == null || rest.length() == 0)) {
            try { return json(200, new JSONObject().put("presets", roleResources.listPresets())); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("POST".equals(method) && (rest == null || rest.length() == 0)) {
            JSONObject ps = roleResources.createPreset(parse(body));
            if (ps == null) return err(400, "invalid preset");
            try { return json(200, new JSONObject().put("ok", true).put("preset", ps)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("PUT".equals(method) && rest != null && rest.length() > 0) {
            JSONObject ps = roleResources.updatePreset(rest, parse(body));
            if (ps == null) return err(404, "preset not found");
            try { return json(200, new JSONObject().put("ok", true).put("preset", ps)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("DELETE".equals(method) && rest != null && rest.length() > 0) {
            if (!roleResources.deletePreset(rest)) return err(404, "preset not found");
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response memoryRoute(String method, String rest, byte[] body) {
        if (rest == null || rest.length() == 0) {
            if ("GET".equals(method)) {
                JSONObject o = new JSONObject();
                try { o.put("memories", memoryStore.listJson()); } catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("POST".equals(method)) {
                JSONObject d = parse(body);
                if (d == null) return err(400, "bad json");
                JSONObject saved = memoryStore.saveMemory(
                        d.optString("title", ""), d.optString("content", ""), d.optString("tags", ""));
                if (saved == null) return err(400, "title or content required");
                JSONObject o = new JSONObject();
                try { o.put("memory", saved); } catch (JSONException ignored) {}
                return json(201, o);
            }
            return err(405, "method not allowed");
        }
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            JSONObject updated = memoryStore.updateMemory(rest, d.optString("title", ""), d.optString("content", ""), d.optString("tags", ""));
            if (updated == null) return err(404, "memory not found");
            try { return json(200, new JSONObject().put("ok", true).put("memory", updated)); }
            catch (JSONException e) { return err(500, e.getMessage()); }
        }
        if ("DELETE".equals(method)) {
            if (!memoryStore.delete(rest)) return err(404, "memory not found");
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response backupRoute(String method, byte[] body) {
        if ("GET".equals(method)) {
            return json(200, backupService.exportSnapshot(KERNEL_VERSION));
        }
        if ("POST".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "备份 JSON 格式无效");
            try {
                int restored = backupService.restoreSnapshot(d);
                JSONObject res = new JSONObject();
                try { res.put("ok", true).put("restored", restored); } catch (JSONException ignored) {}
                return json(200, res);
            } catch (Exception e) {
                return err(400, "恢复失败: " + e.getMessage());
            }
        }
        return err(405, "method not allowed");
    }

    private Response logsRoute(String method, Map<String, String> query) {
        if ("GET".equals(method)) {
            String level = query.get("level");
            String tag = query.get("tag");
            int limit = 100;
            if (query.containsKey("limit")) {
                try { limit = Integer.parseInt(query.get("limit")); } catch (Exception ignored) {}
            }
            JSONObject o = new JSONObject();
            try {
                o.put("items", logger.query(level, tag, limit));
                o.put("total", logger.count());
            } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("DELETE".equals(method)) {
            if (!logger.clear()) return err(500, "clear failed");
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response profileRoute(String method, byte[] body) {
        if ("GET".equals(method)) return json(200, configStore.readProfile());
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            JSONObject old = configStore.readProfile();
            String content = d.has("content") ? d.optString("content", "") : old.optString("content", "");
            boolean enabled = d.has("enabled") ? d.optBoolean("enabled", true) : old.optBoolean("enabled", true);
            if (content.length() > 4000) content = content.substring(0, 4000);
            if (!configStore.writeProfile(content, enabled)) return err(500, "save failed");
            JSONObject out = new JSONObject();
            try { out.put("content", content).put("enabled", enabled); } catch (JSONException ignored) {}
            logger.info("CONFIG", "User profile updated (enabled=" + enabled + ")");
            return json(200, out);
        }
        return err(405, "method not allowed");
    }

    private Response promptOverrideRoute(String method, byte[] body) {
        if ("GET".equals(method)) {
            JSONObject out = new JSONObject();
            try {
                out.put("guide", effGuide());
                out.put("manual", effManual());
                out.put("overridden", configStore.hasPromptOverride());
                out.put("defaultGuide", guideRules());
                out.put("defaultManual", manual());
            } catch (JSONException ignored) {}
            return json(200, out);
        }
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            String g = d.has("guide") ? d.optString("guide", guideRules()) : effGuide();
            String m = d.has("manual") ? d.optString("manual", manual()) : effManual();
            if (g.length() > 20000) g = g.substring(0, 20000);
            if (m.length() > 20000) m = m.substring(0, 20000);
            if (!configStore.writePromptOverride(g, m)) return err(500, "save failed");
            JSONObject out = new JSONObject();
            try { out.put("guide", g).put("manual", m).put("overridden", true); } catch (JSONException ignored) {}
            logger.info("PROMPT", "System prompt override saved");
            return json(200, out);
        }
        if ("DELETE".equals(method)) {
            if (!configStore.clearPromptOverride()) return err(500, "reset failed");
            JSONObject out = new JSONObject();
            try { out.put("guide", guideRules()).put("manual", manual()).put("overridden", false); } catch (JSONException ignored) {}
            logger.info("PROMPT", "System prompt override reset to default");
            return json(200, out);
        }
        return err(405, "method not allowed");
    }

    private String effGuide() {
        return configStore.promptOverrideOr("guide", guideRules());
    }

    private String effManual() {
        return configStore.promptOverrideOr("manual", manual());
    }

    /** v1.3.0：原地重新生成指定下标的一条 AI 消息，绝不删除其后消息、也绝不重发上一条消息。 */
    private Response handleRegenerateMessage(String aid, int idx, byte[] body) {
        JSONObject data = parse(body);
        if (data == null) data = new JSONObject();
        String sessionId = data.optString("sessionId", "");
        String channelId = data.optString("channelId", "");
        String model = data.optString("model", "");
        String effort = data.optString("reasoningEffort", "");
        boolean paramOn = configStore.prefBoolean("reasoningParamOn", false);

        JSONObject agent;
        JSONArray histBefore = new JSONArray();
        String prevUser = "";
        synchronized (store) {
            agent = store.find(aid);
            if (agent == null) return err(404, "agent not found");
            JSONObject s = store.findSession(aid, sessionId);
            JSONArray msgs = s == null ? agent.optJSONArray("messages") : s.optJSONArray("messages");
            if (msgs == null || idx <= 0 || idx >= msgs.length()) return err(400, "invalid message index");
            JSONObject target = msgs.optJSONObject(idx);
            if (target == null || !"assistant".equals(target.optString("role", ""))) {
                return err(400, "仅支持重新生成 AI 回复");
            }
            int userIdx = -1;
            for (int i = idx - 1; i >= 0; i--) {
                JSONObject m = msgs.optJSONObject(i);
                if (m != null && "user".equals(m.optString("role", ""))) {
                    prevUser = ContextManager.stripZeroWidth(m.optString("content", "")).trim();
                    userIdx = i;
                    break;
                }
            }
            if (userIdx < 0 || prevUser.length() == 0) return err(400, "no preceding user prompt found");
            for (int i = 0; i < userIdx; i++) {
                JSONObject m = msgs.optJSONObject(i);
                if (m != null) histBefore.put(m);
            }
        }

        final JSONArray hist = ContextManager.prepareHistory(histBefore, ContextManager.DEFAULT_MAX_HISTORY_CHARS);
        String effectiveChannel = (channelId == null || channelId.length() == 0) ? (channels == null ? "builtin" : channels.defaultId()) : channelId;
        String effectiveModel = model;
        if ((effectiveModel == null || effectiveModel.length() == 0) && channels != null) {
            JSONObject ch = channels.find(effectiveChannel);
            if (ch != null) effectiveModel = ch.optString("model", "");
        }
        String recalledMem = memoryStore.recallForPrompt(prevUser, 3);
        PromptContext pctx = buildPromptContext(
                aid, agent.optString("name", "小助手"), agent.optString("setting", ""),
                sessionId, effectiveChannel, effectiveModel,
                "", "", recalledMem, effort, paramOn);
        final SystemPromptEngine.AssemblyResult assembled = promptEngine.assemble(pctx);
        String protocol = pctx.protocol;

        JSONArray toolTrace = new JSONArray();
        boolean loopOn = configStore.prefBoolean("agentLoop", true);
        long t0 = System.currentTimeMillis();
        String answer;
        if ("openai".equals(protocol)) {
            String baseUrl = "", apiKey = "", chosenModel = effectiveModel, chErr = null;
            if (channels == null) {
                baseUrl = settings.baseUrl(); apiKey = settings.apiKey(); chosenModel = settings.model();
            } else {
                JSONObject ch = channels.find(effectiveChannel);
                if (ch == null) chErr = "未配置上游：所选渠道不存在";
                else if (!ch.optBoolean("enabled", true)) chErr = "未配置上游：该渠道已停用";
                else {
                    baseUrl = ch.optString("baseUrl", "");
                    apiKey = ch.optString("apiKey", "");
                    chosenModel = pickChannelModel(ch, model);
                }
            }
            if (chErr != null) answer = chErr;
            else answer = operitExecutor.runOpenAiNative(
                    baseUrl, apiKey, chosenModel,
                    assembled.systemText, hist, prevUser, null,
                    paramOn ? effort : "", loopOn, toolTrace, null);
        } else {
            answer = loopOn
                    ? agentRuntime.run(prevUser, new AgentRuntime.UpstreamInvoker() {
                        public String invoke(String p, JSONArray extra) {
                            return callUpstreamWithSystem(channelId, p, hist, assembled.systemText, model, null, extra);
                        }
                    }, toolTrace)
                    : routeChatWithSystem(channelId, prevUser, hist, assembled.systemText, model, null);
        }

        if (isFailureAnswer(answer)) {
            return err(502, answer);
        }
        synchronized (store) {
            store.replaceAndTruncateAfter(aid, sessionId, idx, answer);
        }
        try {
            return json(200, new JSONObject()
                    .put("ok", true)
                    .put("index", idx)
                    .put("answer", answer)
                    .put("toolCalls", toolTrace)
                    .put("elapsedMs", System.currentTimeMillis() - t0));
        } catch (JSONException e) {
            return err(500, e.getMessage());
        }
    }

    private Response agentsItemRoute(String method, String rest, Map<String, String> query, byte[] body) {
        int mi = rest.indexOf("/messages/");
        if (mi > 0) {
            String aid = rest.substring(0, mi);
            String idxStr = rest.substring(mi + "/messages/".length());
            if ("POST".equals(method) && "batch_delete".equals(idxStr)) {
                JSONObject bd = parse(body);
                String bsid = bd == null ? "" : bd.optString("sessionId", "");
                JSONArray idxs = bd == null ? null : bd.optJSONArray("indices");
                synchronized (store) {
                    int cnt = store.deleteMessages(aid, bsid, idxs);
                    try { return json(200, new JSONObject().put("ok", true).put("deleted", cnt)); }
                    catch (JSONException e) { return err(500, e.getMessage()); }
                }
            }
            if ("POST".equals(method) && idxStr.endsWith("/truncate")) {
                String numStr = idxStr.substring(0, idxStr.length() - "/truncate".length());
                int tIdx;
                try { tIdx = Integer.parseInt(numStr); } catch (Exception e) { return err(400, "bad index"); }
                JSONObject td = parse(body);
                String tsid = td == null ? "" : td.optString("sessionId", "");
                synchronized (store) {
                    if (!store.truncateFrom(aid, tsid, tIdx)) return err(400, "invalid index");
                    return okJson();
                }
            }
            if ("POST".equals(method) && idxStr.endsWith("/regenerate")) {
                String numStr = idxStr.substring(0, idxStr.length() - "/regenerate".length());
                int rIdx;
                try { rIdx = Integer.parseInt(numStr); } catch (Exception e) { return err(400, "bad index"); }
                return handleRegenerateMessage(aid, rIdx, body);
            }
            JSONObject md = parse(body);
            String sid = md == null ? "" : md.optString("sessionId", "");
            int idx;
            try { idx = Integer.parseInt(idxStr); } catch (Exception e) { return err(400, "bad index"); }
            if ("DELETE".equals(method)) {
                synchronized (store) {
                    if (!store.deleteMessage(aid, sid, idx)) return err(404, "message not found");
                    return okJson();
                }
            }
            if ("PUT".equals(method)) {
                if (md == null) return err(400, "bad json");
                String content = md.optString("content", "");
                synchronized (store) {
                    if (!store.updateMessage(aid, sid, idx, content)) return err(404, "message not found");
                    return okJson();
                }
            }
            return err(405, "method not allowed");
        }
        if (rest.endsWith("/config")) {
            if (!"PUT".equals(method)) return err(405, "method not allowed");
            String aid = rest.substring(0, rest.length() - "/config".length());
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            synchronized (store) {
                JSONObject updated = store.updateCardConfig(aid, d);
                if (updated == null) return err(404, "agent not found");
                try { return json(200, new JSONObject().put("ok", true).put("cardConfig", updated)); }
                catch (JSONException e) { return err(500, e.getMessage()); }
            }
        }
        if (rest.endsWith("/interrupt")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String aid = rest.substring(0, rest.length() - "/interrupt".length());
            JSONObject id2 = parse(body);
            String sid = id2 == null ? "" : id2.optString("sessionId", "");
            String note = id2 == null ? "" : id2.optString("note", "用户取消了本轮生成");
            String partial = id2 == null ? "" : id2.optString("partialContent", "").trim();
            synchronized (store) {
                if (store.find(aid) == null) return err(404, "agent not found");
                store.appendInterruptedMessage(aid, sid, partial, note);
                logger.info("CHAT", "Generation interrupted by user (agent=" + aid + ", partialLen=" + partial.length() + ")");
                return okJson();
            }
        }
        int si = rest.indexOf("/sessions");
        if (si > 0) {
            String aid = rest.substring(0, si);
            String sub = rest.substring(si + "/sessions".length());
            if (sub.length() == 0) return sessionsRoute(method, aid, body);
            if (sub.startsWith("/") && sub.endsWith("/vars") && sub.length() > "/vars".length() + 1) {
                String sid = sub.substring(1, sub.length() - "/vars".length());
                synchronized (store) {
                    if ("GET".equals(method)) {
                        try { return json(200, new JSONObject().put("vars", store.getSessionVars(aid, sid))); }
                        catch (JSONException e) { return err(500, e.getMessage()); }
                    }
                    if ("PUT".equals(method) || "POST".equals(method)) {
                        JSONObject d = parse(body);
                        JSONObject varsObj = d != null && d.has("vars") ? d.optJSONObject("vars") : d;
                        boolean replaceAll = d != null && d.optBoolean("replace", false);
                        JSONObject updated = store.setSessionVars(aid, sid, varsObj, replaceAll);
                        try { return json(200, new JSONObject().put("ok", true).put("vars", updated)); }
                        catch (JSONException e) { return err(500, e.getMessage()); }
                    }
                }
                return err(405, "method not allowed");
            }
            if (sub.startsWith("/") && sub.length() > 1) {
                return sessionItemRoute(method, aid, sub.substring(1), body);
            }
            return err(404, "not found");
        }
        if (rest.endsWith("/clear")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/clear".length());
            JSONObject cd = parse(body);
            String sid = cd == null ? "" : cd.optString("sessionId", "");
            synchronized (store) {
                if (!store.clearMessages(id, sid)) return err(404, "agent not found");
                JSONObject o = new JSONObject();
                try { o.put("ok", true).put("agent", publicAgent(store.find(id))); } catch (JSONException ignored) {}
                return json(200, o);
            }
        }
        if (rest.endsWith("/memorize")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/memorize".length());
            JSONObject d = parse(body);
            String sid = d == null ? "" : d.optString("sessionId", "");
            return memorizeSession(id, sid);
        }
        if (rest.endsWith("/compress")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/compress".length());
            JSONObject d = parse(body);
            String sid = d == null ? "" : d.optString("sessionId", "");
            return compressSession(id, sid);
        }
        if (rest.endsWith("/tables/reset")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/tables/reset".length());
            JSONObject d = parse(body);
            String sid = d == null ? "" : d.optString("sessionId", "");
            memoryTableStore.clearSession(id, sid);
            JSONObject out = new JSONObject();
            try { out.put("ok", true).put("tables", memoryTableStore.getTables(id, sid)); } catch (JSONException ignored) {}
            return json(200, out);
        }
        if (rest.endsWith("/tables/extract")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/tables/extract".length());
            JSONObject d = parse(body);
            String sid = d == null ? "" : d.optString("sessionId", "");
            String chId = d == null ? "" : d.optString("channelId", "");
            String mdl = d == null ? "" : d.optString("model", "");
            JSONObject out = memoryTableService.extractAndApply(id, sid, chId, mdl);
            int code = out.optInt("_code", 200);
            out.remove("_code");
            return json(code, out);
        }
        if (rest.endsWith("/tables")) {
            if (!"PUT".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/tables".length());
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            String sid = d.optString("sessionId", "");
            JSONArray tbls = d.optJSONArray("tables");
            if (tbls == null) return err(400, "tables required");
            memoryTableStore.setTables(id, sid, tbls);
            return okJson();
        }
        if (rest.endsWith("/active_task")) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/active_task".length());
            String sid = (query != null && query.containsKey("sessionId")) ? query.get("sessionId") : "";
            ChatJob job = findChatJob(id, sid);
            JSONObject out = new JSONObject();
            try {
                out.put("ok", true);
                if (job != null) {
                    JSONObject snap = job.toSnapshotJson();
                    java.util.Iterator<String> it = snap.keys();
                    while (it.hasNext()) {
                        String k = it.next();
                        out.put(k, snap.opt(k));
                    }
                } else {
                    out.put("active", false).put("status", "idle");
                }
                JSONArray runningKeys = new JSONArray();
                for (ChatJob j : chatJobs.values()) {
                    if (j != null && "running".equals(j.status)) {
                        runningKeys.put(j.agentId + "::" + j.sessionId);
                    }
                }
                out.put("runningJobs", runningKeys);
            } catch (JSONException ignored) {}
            return json(200, out);
        }
        if (rest.endsWith("/cancel_task")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/cancel_task".length());
            JSONObject d = parse(body);
            String sid = d == null ? "" : d.optString("sessionId", "");
            ChatJob job = findChatJob(id, sid);
            if (job != null) job.requestCancel();
            return okJson();
        }
        if (rest.endsWith("/chat")) {
            if (!"POST".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/chat".length());
            JSONObject data = parse(body);
            if (data == null) return err(400, "bad json");
            String prompt = data.optString("prompt", "").trim();
            JSONArray images = attachmentManager.inspectAndNormalizeImages(data.optJSONArray("images"));
            boolean hasImages = images != null && images.length() > 0;
            if (prompt.length() == 0 && hasImages) {
                prompt = "请仔细查看我附带的图片，说明图片内容并回答可能的问题。";
            }
            if (prompt.length() == 0) return err(400, "prompt required");
            JSONArray activeSkillNames = data.optJSONArray("skills");
            String skillPrompt = "";
            if (skills != null) {
                if (activeSkillNames != null && activeSkillNames.length() > 0) {
                    skillPrompt = skills.promptForNames(activeSkillNames);
                }
                if (skillPrompt.length() == 0) {
                    skillPrompt = skills.promptFor(prompt);
                }
            }
            JSONObject prefs = configStore.readPrefsJson();
            String effort = normalizeEffort(data.optString("reasoningEffort", prefs.optString("reasoningEffort", "high")));
            boolean paramOn = configStore.prefBoolean("reasoningParamOn", false);
            OpenAiClient.setReasoningEffort(paramOn ? effort : "");
            return chatWithAgent(id, prompt, data.optString("channelId", ""),
                    data.optString("model", ""), skillPrompt, images,
                    data.optString("sessionId", ""), effort, paramOn);
        }
        if ("GET".equals(method)) {
            synchronized (store) {
                JSONObject a = store.find(rest);
                if (a == null) return err(404, "agent not found");
                JSONObject o = new JSONObject();
                try { o.put("agent", a); } catch (JSONException ignored) {}
                return json(200, o);
            }
        }
        if ("PUT".equals(method)) {
            JSONObject data = parse(body);
            if (data == null) return err(400, "bad json");
            String name = data.optString("name", "").trim();
            if (name.length() == 0) return err(400, "name required");
            synchronized (store) {
                JSONObject a;
                if (store.nameExists(name, rest)) return err(409, "name exists");
                try { a = store.update(rest, name, data.optString("setting", "").trim()); if (a != null && data.has("firstMes")) store.setFirstMes(rest, data.optString("firstMes", "")); if (a != null && data.has("avatar")) store.setAvatar(rest, data.optString("avatar", "")); }
                catch (JSONException e) { return err(400, "update failed"); }
                if (a == null) return err(404, "agent not found");
                JSONObject o = new JSONObject();
                try { o.put("agent", publicAgent(a)); } catch (JSONException ignored) {}
                return json(200, o);
            }
        }
        if ("DELETE".equals(method)) {
            synchronized (store) { store.delete(rest); }
            if (memoryTableStore != null) memoryTableStore.clearAgent(rest);
            if (roleResources != null) roleResources.deleteWorldbooksByAgent(rest);
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response sessionsRoute(String method, String aid, byte[] body) {
        synchronized (store) {
            JSONObject a = store.find(aid);
            if (a == null) return err(404, "agent not found");
            if ("GET".equals(method)) {
                JSONObject o = new JSONObject();
                try {
                    o.put("sessions", store.sessions(aid))
                     .put("activeSessionId", a.optString("activeSessionId", "s1"));
                } catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("POST".equals(method)) {
                JSONObject d = parse(body);
                if (d == null) return err(400, "bad json");
                try {
                    JSONObject s1 = store.createSession(aid, d.optString("name", ""));
                    if (s1 == null) return err(404, "agent not found");
                    return json(201, new JSONObject().put("session", s1));
                } catch (JSONException e) { return err(400, "create failed"); }
            }
            return err(405, "method not allowed");
        }
    }

    private boolean hasSession(String aid, String sid) {
        JSONArray ss = store.sessions(aid);
        if (ss == null) return false;
        for (int i = 0; i < ss.length(); i++) {
            JSONObject o = ss.optJSONObject(i);
            if (o != null && sid.equals(o.optString("id", ""))) return true;
        }
        return false;
    }

    private Response sessionItemRoute(String method, String aid, String sid, byte[] body) {
        synchronized (store) {
            if (!hasSession(aid, sid)) return err(404, "session not found");
            if ("PUT".equals(method)) {
                JSONObject d = parse(body);
                if (d == null) return err(400, "bad json");
                if (d.has("active")) {
                    if (!store.selectSession(aid, sid)) return err(400, "select failed");
                } else if (d.has("name")) {
                    if (!store.renameSession(aid, sid, d.optString("name", "")))
                        return err(400, "name required");
                }
                JSONObject o = new JSONObject();
                try { o.put("ok", true).put("agent", publicAgent(store.find(aid))); } catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("DELETE".equals(method)) {
                if (!store.deleteSession(aid, sid)) return err(400, "delete failed");
                // 只返回极简 {"ok":true}，绝不回传几百KB的 publicAgent 阻塞连接池
                JSONObject o = new JSONObject();
                try { o.put("ok", true); } catch (JSONException ignored) {}
                // 清理世界书与记忆表放到 store 锁外异步执行，避免锁嵌套和延长持锁
                if (roleResources != null || memoryTableStore != null) {
                    final String fAid = aid, fSid = sid;
                    if (httpPool != null) {
                        httpPool.execute(new Runnable() {
                            public void run() {
                                try { if (roleResources != null) roleResources.deleteWorldbooksBySession(fAid, fSid); } catch (Exception ignored) {}
                                try { if (memoryTableStore != null) memoryTableStore.clearSession(fAid, fSid); } catch (Exception ignored) {}
                            }
                        });
                    }
                }
                return json(200, o);
            }
            return err(405, "method not allowed");
        }
    }

    private JSONArray listAgents() {
        JSONArray out = new JSONArray();
        synchronized (store) {
            JSONArray a = store.agents();
            for (int i = 0; i < a.length(); i++) {
                JSONObject item = a.optJSONObject(i);
                if (item != null) out.put(publicAgent(item));
            }
        }
        return out;
    }

    private PromptContext buildPromptContext(
            String agentId, String agentName, String setting, String sessionId,
            String channelId, String modelName, String skillPrompt,
            String attachmentSummary, String recalledMemories, String effort, boolean paramOn) {
        return buildPromptContext(agentId, agentName, setting, sessionId, channelId, modelName,
                skillPrompt, attachmentSummary, recalledMemories, effort, paramOn, "");
    }

    private PromptContext buildPromptContext(
            String agentId, String agentName, String setting, String sessionId,
            String channelId, String modelName, String skillPrompt,
            String attachmentSummary, String recalledMemories, String effort, boolean paramOn, String userPromptText) {
        PromptContext ctx = new PromptContext();
        ctx.agentId = agentId == null ? "" : agentId;
        ctx.agentName = (agentName == null || agentName.length() == 0) ? "小助手" : agentName;
        ctx.agentSetting = setting == null ? "" : setting;
        ctx.sessionId = sessionId == null ? "" : sessionId;
        ctx.channelId = channelId == null ? "" : channelId;
        ctx.modelName = modelName == null ? "" : modelName;
        ctx.protocol = protocolOfChannel(channelId);

        JSONObject cardCfg = null;
        if (agentId != null && agentId.length() > 0) {
            synchronized (store) {
                JSONObject agObj = store.find(agentId);
                if (agObj != null) cardCfg = agObj.optJSONObject("cardConfig");
            }
        }
        JSONArray wbHist = null;
        if (agentId != null && agentId.length() > 0) {
            synchronized (store) {
                JSONObject sObj = store.findSession(agentId, sessionId);
                if (sObj != null) wbHist = sObj.optJSONArray("messages");
            }
        }
        JSONArray extraWbs = cardCfg == null ? null : cardCfg.optJSONArray("worldbookIds");
        String activePresetId = cardCfg == null ? "" : cardCfg.optString("presetId", "").trim();
        String renderedMainOverride = this.pendingRenderedPresetMain;
        this.pendingRenderedPresetMain = null;
        String piText = activePresetId.length() > 0
                ? ((renderedMainOverride != null && renderedMainOverride.length() > 0) ? renderedMainOverride : roleResources.buildPresetMainText(activePresetId))
                : roleResources.buildPromptInsertsText(cardCfg == null ? null : cardCfg.optJSONArray("promptInsertIds"));
        java.util.List<String> hitWbs = new java.util.ArrayList<String>();
        roleResources.setActiveMatchSessionId(sessionId);
        String wbAfterSys = roleResources.buildWorldbooksText(agentId, extraWbs, userPromptText, wbHist, "after_sys", hitWbs);
        String wbBeforeChar = roleResources.buildWorldbooksText(agentId, extraWbs, userPromptText, wbHist, "before_char", hitWbs);
        String wbAfterChar = roleResources.buildWorldbooksText(agentId, extraWbs, userPromptText, wbHist, "after_char", hitWbs);
        java.util.List<JSONObject> depthList = roleResources.buildDepthInjections(agentId, extraWbs, userPromptText, wbHist, hitWbs);
        java.util.List<JSONObject> renderedDepthOverride = this.pendingRenderedPresetDepth;
        this.pendingRenderedPresetDepth = null;
        if (activePresetId.length() > 0) {
            java.util.List<JSONObject> psDepth = (renderedDepthOverride != null && !renderedDepthOverride.isEmpty())
                    ? renderedDepthOverride
                    : roleResources.buildPresetDepthInjections(activePresetId);
            if (psDepth != null && !psDepth.isEmpty()) depthList.addAll(psDepth);
        }
        this.lastDepthWorldbooks = depthList;
        JSONArray hitArr = new JSONArray();
        for (int hi = 0; hi < hitWbs.size(); hi++) hitArr.put(hitWbs.get(hi));
        this.lastHitWorldbooks = hitArr;

        // v1.3.4：提示词插入、角色卡设定、世界书全部归入系统提示词类别，严格保持注入顺序
        StringBuilder sysBuf = new StringBuilder(effGuide());
        if (piText.length() > 0) sysBuf.append("\n\n").append(piText);
        if (wbAfterSys.length() > 0) sysBuf.append("\n\n").append(wbAfterSys);
        if (wbBeforeChar.length() > 0) sysBuf.append("\n\n").append(wbBeforeChar);
        if (ctx.agentSetting.length() > 0) sysBuf.append("\n\n【角色卡设定：").append(ctx.agentName).append("】\n").append(ctx.agentSetting);
        if (wbAfterChar.length() > 0) sysBuf.append("\n\n").append(wbAfterChar);
        JSONObject sessVars = null;
        if (agentId != null && agentId.length() > 0) {
            synchronized (store) { sessVars = store.getSessionVars(agentId, sessionId); }
        }
        ctx.guideText = RoleResourceStore.renderPromptTemplate(sysBuf.toString(), ctx.agentName, "用户", sessVars);
        if (this.lastDepthWorldbooks != null && !this.lastDepthWorldbooks.isEmpty()) {
            for (int di = 0; di < this.lastDepthWorldbooks.size(); di++) {
                JSONObject dj = this.lastDepthWorldbooks.get(di);
                if (dj != null) {
                    try {
                        dj.put("content", RoleResourceStore.renderPromptTemplate(dj.optString("content", ""), ctx.agentName, "用户", sessVars));
                    } catch (JSONException ignored) {}
                }
            }
        }
        ctx.agentSetting = "";
        ctx.manualText = effManual();

        // v1.3.2：用户设定与长期记忆默认关闭，由每张角色卡独立开关控制
        boolean useProfile = cardCfg != null && cardCfg.optBoolean("useUserProfile", false);
        boolean useMem = cardCfg != null && cardCfg.optBoolean("useMemory", false);
        JSONObject profile = configStore.readProfile();
        ctx.profileContent = profile.optString("content", "");
        ctx.profileEnabled = useProfile && ctx.profileContent.trim().length() > 0;

        ctx.reasoningEffort = effort;
        ctx.reasoningParamOn = paramOn;
        ctx.agentLoopEnabled = configStore.prefBoolean("agentLoop", true);
        ctx.skillPrompt = skillPrompt == null ? "" : skillPrompt;
        ctx.attachmentSummary = attachmentSummary == null ? "" : attachmentSummary;
        String baseMem = useMem && recalledMemories != null ? recalledMemories : "";
        if (configStore.prefBoolean("memTableEnabled", false) && memoryTableStore != null) {
            String tableMd = memoryTableStore.renderMarkdownForPrompt(agentId, sessionId);
            if (tableMd != null && tableMd.length() > 0) {
                String tblBlock = "【当前会话记忆表格（请严格遵守以下已记录的事实与状态）】\n" + tableMd;
                baseMem = baseMem.length() == 0 ? tblBlock : (baseMem + "\n\n" + tblBlock);
            }
        }
        ctx.recalledMemories = baseMem;
        ctx.toolsCatalog = toolRegistry.listJson();
        ctx.sandboxDir = workspaceFs.root().getAbsolutePath();
        return ctx;
    }

    private Response chatWithAgent(
            String id, String prompt, String channelId, String model,
            String skillPrompt, final JSONArray images, String sessionId,
            String effort, boolean paramOn) {
        long t0 = System.currentTimeMillis();
        JSONObject snapshot;
        synchronized (store) {
            JSONObject a = store.find(id);
            if (a == null) return err(404, "agent not found");
            JSONObject s1 = store.findSession(id, sessionId);
            JSONArray m = s1 == null ? new JSONArray() : s1.optJSONArray("messages");
            JSONArray copy = new JSONArray();
            if (m != null) for (int i = 0; i < m.length(); i++) copy.put(m.opt(i));
            snapshot = new JSONObject();
            try {
                snapshot.put("messages", copy);
                snapshot.put("setting", a.optString("setting", ""));
                snapshot.put("name", a.optString("name", "小助手"));
            } catch (JSONException ignored) {}
            store.appendMessage(id, sessionId, "user", prompt);
        }

        JSONArray hist0 = snapshot.optJSONArray("messages");
        String setting = snapshot.optString("setting", "");
        String agentName = snapshot.optString("name", "小助手");
        final String upPrompt = stripZeroWidth(prompt);
        final JSONArray hist = ContextManager.prepareHistory(hist0, ContextManager.DEFAULT_MAX_HISTORY_CHARS);

        String effectiveChannel = (channelId == null || channelId.length() == 0)
                ? (channels == null ? "builtin" : channels.defaultId()) : channelId;
        String effectiveModel = model;
        if ((effectiveModel == null || effectiveModel.length() == 0) && channels != null) {
            JSONObject c = channels.find(effectiveChannel);
            if (c != null) effectiveModel = c.optString("model", "");
        }
        configStore.rememberLastChannel(effectiveChannel, effectiveModel);

        String attachSummary = attachmentManager.summaryForPrompt(images);
        String recalledMem = memoryStore.recallForPrompt(upPrompt, 3);
        PromptContext pctx = buildPromptContext(
                id, agentName, setting, sessionId, effectiveChannel, effectiveModel,
                skillPrompt, attachSummary, recalledMem, effort, paramOn, upPrompt);
        final SystemPromptEngine.AssemblyResult assembled = promptEngine.assemble(pctx);
        String protocol = pctx.protocol;

        if (configStore.prefBoolean("promptHistoryOn", false)) {
            JSONArray histWithDepth = RoleResourceStore.applyDepthInjections(hist, this.lastDepthWorldbooks);
            JSONArray reqView = ProtocolViewBuilder.buildMessagesView(protocol, assembled.systemText, histWithDepth, upPrompt);
            promptAudit.record(sessionId, protocol, assembled.systemText, assembled.segmentsJson,
                    reqView, setting, upPrompt, hist, effectiveChannel, effectiveModel);
        }

        JSONObject reqMeta = new JSONObject();
        try {
            reqMeta.put("agentId", id)
                   .put("channel", effectiveChannel)
                   .put("model", effectiveModel)
                   .put("protocol", protocol)
                   .put("segments", assembled.segments.size())
                   .put("hasImages", images != null && images.length() > 0);
        } catch (JSONException ignored) {}
        logger.info("CHAT", "Dispatching chat request via AgentRuntime", reqMeta);

        String answer;
        JSONArray toolTrace = new JSONArray();
        boolean loopOn = configStore.prefBoolean("agentLoop", true);
        if ("openai".equals(protocol)) {
            String baseUrl = "";
            String apiKey = "";
            String chosenModel = effectiveModel;
            String chErr = null;
            if (channels == null) {
                baseUrl = settings.baseUrl();
                apiKey = settings.apiKey();
                chosenModel = settings.model();
            } else {
                JSONObject ch = channels.find(effectiveChannel);
                if (ch == null) {
                    chErr = "未配置上游：所选渠道不存在，请到设置里重新选择";
                } else if (!ch.optBoolean("enabled", true)) {
                    chErr = "未配置上游：该渠道已停用";
                } else {
                    baseUrl = ch.optString("baseUrl", "");
                    apiKey = ch.optString("apiKey", "");
                    chosenModel = pickChannelModel(ch, model);
                }
            }
            if (chErr != null) {
                answer = chErr;
            } else if (baseUrl.length() == 0 || chosenModel == null || chosenModel.length() == 0) {
                answer = "未配置上游：请在设置里补全该渠道的 Base URL 和模型名";
            } else {
                String effParam = paramOn ? effort : "";
                answer = operitExecutor.runOpenAiNative(
                        baseUrl, apiKey, chosenModel,
                        assembled.systemText, hist, upPrompt, images,
                        effParam, loopOn, toolTrace);
            }
        } else if (loopOn) {
            answer = agentRuntime.run(upPrompt, new AgentRuntime.UpstreamInvoker() {
                public String invoke(String p, JSONArray extra) {
                    return callUpstreamWithSystem(channelId, p, hist, assembled.systemText, model, images, extra);
                }
            }, toolTrace);
            if (!isFailureAnswer(answer)) {
                appendHist(hist, upPrompt, answer);
            }
        } else {
            answer = routeChatWithSystem(channelId, upPrompt, hist, assembled.systemText, model, images);
        }

        boolean failed = isFailureAnswer(answer);
        long elapsedMs = failed ? 0 : (System.currentTimeMillis() - t0);
        JSONObject doneMeta = new JSONObject();
        try {
            doneMeta.put("elapsedMs", System.currentTimeMillis() - t0)
                    .put("failed", failed)
                    .put("toolCalls", toolTrace.length());
        } catch (JSONException ignored) {}
        if (failed) {
            logger.warn("CHAT", "Chat request failed: " + briefFail(answer), doneMeta);
        } else {
            logger.info("CHAT", "Chat request completed", doneMeta);
        }

        JSONObject o = new JSONObject();
        try {
            o.put("answer", answer);
            synchronized (store) {
                if (!failed) {
                    store.appendMessage(id, sessionId, "assistant", answer, elapsedMs, toolTrace);
                    maybeAutoTitleSession(id, sessionId, upPrompt);
                }
                JSONObject a2 = store.find(id);
                if (a2 != null) o.put("agent", publicAgent(a2));
            }
            if (toolTrace.length() > 0) o.put("toolCalls", toolTrace);
        } catch (JSONException ignored) {}
        return json(200, o);
    }

    private static boolean isFailureAnswer(String answer) {
        return answer == null
                || answer.startsWith("请求失败")
                || "AI返回空内容".equals(answer)
                || answer.startsWith("未配置上游")
                || answer.startsWith("内置模型不支持图片识别");
    }

    private static String briefFail(String answer) {
        String s = answer == null ? "" : answer.trim();
        return s.length() > 120 ? s.substring(0, 120) + "…" : s;
    }

    private String protocolOfChannel(String channelId) {
        if (channels == null) return "openai";
        String cid = (channelId == null || channelId.length() == 0) ? channels.defaultId() : channelId;
        JSONObject c = channels.find(cid);
        if (c == null) return "openai";
        if (Channels.BUILTIN_ID.equals(cid) || "builtin".equals(c.optString("type", ""))) return "core";
        return Providers.protocolOf(c.optString("providerId", c.optString("type", "")));
    }

    private String callUpstreamWithSystem(
            String channelId, String prompt, JSONArray hist, String systemPrompt,
            String model, JSONArray images, JSONArray extra) {
        if (channels == null) {
            if (!settings.isConfigured()) return "未配置上游：请先在设置里填写 Base URL、API Key 和模型名";
            return OpenAiClient.chatOnce(settings.baseUrl(), settings.apiKey(), settings.model(),
                    prompt, hist, "", systemPrompt, images, extra);
        }
        String cid = (channelId == null || channelId.length() == 0) ? channels.defaultId() : channelId;
        JSONObject c = channels.find(cid);
        if (c == null) return "未配置上游：所选渠道不存在，请到设置里重新选择";
        if (!c.optBoolean("enabled", true)) return "未配置上游：该渠道已停用";
        if (Channels.BUILTIN_ID.equals(cid) || "builtin".equals(c.optString("type", ""))) {
            if (images != null && images.length() > 0) {
                return "内置模型不支持图片识别：请在渠道里选用支持视觉的模型后重发";
            }
            return Core.chatOnce(prompt, hist, "", systemPrompt, extra);
        }
        String chosen = pickChannelModel(c, model);
        if (c.optString("baseUrl", "").length() == 0 || chosen.length() == 0) {
            return "未配置上游：请在设置里补全该渠道的 Base URL 和模型名";
        }
        String protocol = Providers.protocolOf(c.optString("providerId", c.optString("type", "")));
        if ("gemini".equals(protocol) || "anthropic".equals(protocol)) {
            return ProtocolClient.chat(protocol, c.optString("baseUrl", ""), c.optString("apiKey", ""),
                    chosen, prompt, hist, "", systemPrompt, images);
        }
        return OpenAiClient.chatOnce(c.optString("baseUrl", ""), c.optString("apiKey", ""),
                chosen, prompt, hist, "", systemPrompt, images, extra);
    }

    private String routeChatWithSystem(
            String channelId, String prompt, JSONArray hist, String systemPrompt,
            String model, JSONArray images) {
        if (channels == null) {
            if (!settings.isConfigured()) return "未配置上游：请先在设置里填写 Base URL、API Key 和模型名";
            return OpenAiClient.chat(settings.baseUrl(), settings.apiKey(),
                    settings.model(), prompt, hist, "", systemPrompt);
        }
        String cid = (channelId == null || channelId.length() == 0) ? channels.defaultId() : channelId;
        JSONObject c = channels.find(cid);
        if (c == null) return "未配置上游：所选渠道不存在，请到设置里重新选择";
        if (!c.optBoolean("enabled", true)) return "未配置上游：该渠道已停用";
        if (Channels.BUILTIN_ID.equals(cid) || "builtin".equals(c.optString("type", ""))) {
            if (images != null && images.length() > 0) {
                return "内置模型不支持图片识别：请在渠道里选用支持视觉的模型后重发";
            }
            return Core.chat(prompt, hist, "", systemPrompt);
        }
        String chosen = pickChannelModel(c, model);
        if (c.optString("baseUrl", "").length() == 0 || chosen.length() == 0) {
            return "未配置上游：请在设置里补全该渠道的 Base URL 和模型名";
        }
        String protocol = Providers.protocolOf(c.optString("providerId", c.optString("type", "")));
        if ("gemini".equals(protocol) || "anthropic".equals(protocol)) {
            return ProtocolClient.chat(protocol, c.optString("baseUrl", ""), c.optString("apiKey", ""),
                    chosen, prompt, hist, "", systemPrompt, images);
        }
        return OpenAiClient.chatWithImages(c.optString("baseUrl", ""), c.optString("apiKey", ""),
                chosen, prompt, hist, "", systemPrompt, images);
    }

    private Response promptPreview(String method, byte[] body) {
        if (!"POST".equals(method)) return err(405, "method not allowed");
        JSONObject d = parse(body);
        String agentId = d == null ? "" : d.optString("agentId", "");
        String setting = "";
        String agentName = "小助手";
        synchronized (store) {
            JSONObject a = agentId.length() > 0 ? store.find(agentId) : null;
            if (a != null) {
                setting = a.optString("setting", "");
                agentName = a.optString("name", "小助手");
            }
        }
        String vprompt = d == null ? "" : d.optString("prompt", "").trim();
        if (vprompt.length() == 0) vprompt = "（虚拟请求：仅用于预览提示词，不会发送给模型）";
        String skillPrompt = "";
        if (skills != null) {
            JSONArray names = d == null ? null : d.optJSONArray("skills");
            if (names != null && names.length() > 0) skillPrompt = skills.promptForNames(names);
            if (skillPrompt.length() == 0) skillPrompt = skills.promptFor(vprompt);
        }
        String channelId = d == null ? "" : d.optString("channelId", "");
        String modelName = d == null ? "" : d.optString("model", "");
        if (modelName.length() == 0 && channels != null) {
            String cid = channelId.length() == 0 ? channels.defaultId() : channelId;
            JSONObject c = channels.find(cid);
            if (c != null) modelName = c.optString("model", c.optString("name", ""));
        }
        JSONArray vhist = d == null ? null : d.optJSONArray("history");
        if (vhist == null) {
            String sid = d == null ? "" : d.optString("sessionId", "");
            vhist = new JSONArray();
            synchronized (store) {
                JSONObject s1 = (agentId.length() > 0) ? store.findSession(agentId, sid) : null;
                JSONArray m = s1 == null ? null : s1.optJSONArray("messages");
                if (m != null) for (int i = 0; i < m.length(); i++) vhist.put(m.opt(i));
            }
            vhist = cleanHistForUpstream(vhist);
        }

        JSONObject prefs = configStore.readPrefsJson();
        String effort = normalizeEffort(prefs.optString("reasoningEffort", "high"));
        boolean paramOn = configStore.prefBoolean("reasoningParamOn", false);

        String previewSid = d == null ? "" : d.optString("sessionId", "");
        String previewMem = memoryStore.recallForPrompt(vprompt, 3);
        PromptContext pctx = buildPromptContext(
                agentId, agentName, setting, previewSid, channelId, modelName,
                skillPrompt, "", previewMem, effort, paramOn);
        SystemPromptEngine.AssemblyResult assembled = promptEngine.assemble(pctx);

        JSONObject o = new JSONObject();
        try {
            o.put("system", assembled.systemText);
            o.put("segments", assembled.segmentsJson);
            o.put("messages", ProtocolViewBuilder.buildMessagesView(pctx.protocol, assembled.systemText, RoleResourceStore.applyDepthInjections(vhist, this.lastDepthWorldbooks), vprompt));
            o.put("protocol", pctx.protocol);
            o.put("model", modelName);
            o.put("ts", System.currentTimeMillis());
            o.put("tools", com.helper.app.core.llm.OperitLlmClient.buildOpenAiTools(toolRegistry.listJson()));
            o.put("model", modelName);
            o.put("setting", setting);
            o.put("kernelVersion", KERNEL_VERSION);
            o.put("totalChars", assembled.systemText.length());
            o.put("toolCount", toolRegistry.count());
            o.put("hookCount", promptEngine.hookCount());
            o.put("estimatedTokens", PromptAuditStore.estimateTokens(assembled.systemText, vprompt, vhist));
            o.put("ts", System.currentTimeMillis());
        } catch (JSONException ignored) {}
        return json(200, o);
    }

    private Response promptLog(String method) {
        if ("GET".equals(method)) {
            JSONObject o = new JSONObject();
            try {
                o.put("items", promptAudit.list());
                o.put("enabled", configStore.prefBoolean("promptHistoryOn", false));
                o.put("kernelVersion", KERNEL_VERSION);
            } catch (JSONException ignored) {}
            return json(200, o);
        }
        if ("DELETE".equals(method)) {
            if (!promptAudit.clear()) return err(500, "clear failed");
            return okJson();
        }
        return err(405, "method not allowed");
    }

    static String stripZeroWidth(String s) {
        if (s == null || s.length() == 0) return s;
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c != '\u200b') sb.append(c);
        }
        return sb.toString();
    }

    private static JSONArray cleanHistForUpstream(JSONArray hist) {
        if (hist == null) return null;
        JSONArray out = new JSONArray();
        for (int i = 0; i < hist.length(); i++) {
            Object o = hist.opt(i);
            if (o instanceof JSONObject) {
                JSONObject m = (JSONObject) o;
                try {
                    out.put(new JSONObject(m.toString()).put("content", stripZeroWidth(m.optString("content", ""))));
                } catch (JSONException e) {
                    out.put(o);
                }
            } else {
                out.put(o);
            }
        }
        return out;
    }

    private static void appendHist(JSONArray hist, String prompt, String answer) {
        try {
            if (hist != null) {
                hist.put(new JSONObject().put("role", "user").put("content", prompt));
                hist.put(new JSONObject().put("role", "assistant").put("content", answer));
            }
        } catch (JSONException ignored) {}
    }

    private static String pickChannelModel(JSONObject c, String model) {
        String want = model == null ? "" : model.trim();
        String def = c.optString("model", "").trim();
        JSONArray ms = c.optJSONArray("models");
        if (ms != null && want.length() > 0) {
            for (int i = 0; i < ms.length(); i++) {
                if (want.equals(ms.optString(i, ""))) return want;
            }
        }
        return def;
    }

    private Response channelsRoute(String method, String rest, byte[] body) {
        if (channels == null) return err(404, "channels not available");
        if (rest == null || rest.length() == 0) {
            if ("GET".equals(method)) {
                JSONObject o = new JSONObject();
                try { o.put("channels", channels.publicJson()).put("defaultId", channels.defaultId()); }
                catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("POST".equals(method)) {
                JSONObject d = parse(body);
                if (d == null) return err(400, "bad json");
                String name = d.optString("name", "").trim();
                if (name.length() == 0) return err(400, "name required");
                try {
                    JSONObject c = channels.createFull(name, d.optString("baseUrl", ""),
                            d.optString("apiKey", ""), d.optString("model", ""),
                            d.optJSONArray("models"), d.optString("providerId", ""));
                    JSONObject o = new JSONObject();
                    o.put("channel", c);
                    logger.info("CONFIG", "Channel created: " + name);
                    return json(201, o);
                } catch (JSONException e) { return err(400, "create failed"); }
            }
            return err(405, "method not allowed");
        }
        if (rest.endsWith("/models")) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            return fetchModels(rest.substring(0, rest.length() - "/models".length()));
        }
        if (rest.endsWith("/key")) {
            if (!"GET".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/key".length());
            JSONObject c = channels.find(id);
            if (c == null) return err(404, "channel not found");
            JSONObject o = new JSONObject();
            try { o.put("apiKey", c.optString("apiKey", "")); } catch (JSONException ignored) {}
            return json(200, o);
        }
        if (rest.endsWith("/enable")) {
            if (!"PUT".equals(method)) return err(405, "method not allowed");
            String id = rest.substring(0, rest.length() - "/enable".length());
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            try {
                JSONObject c = channels.setEnabled(id, d.optBoolean("enabled", true));
                if (c == null) return err(400, "内置模型不可停用，或渠道不存在");
                return json(200, new JSONObject().put("channel", c));
            } catch (JSONException e) { return err(400, "update failed"); }
        }
        if ("GET".equals(method)) {
            if (channels.find(rest) == null) return err(404, "channel not found");
            JSONArray pub = channels.publicJson();
            for (int i = 0; i < pub.length(); i++) {
                JSONObject p = pub.optJSONObject(i);
                if (p != null && rest.equals(p.optString("id", ""))) {
                    JSONObject o = new JSONObject();
                    try { o.put("channel", p); } catch (JSONException ignored) {}
                    return json(200, o);
                }
            }
            return err(404, "channel not found");
        }
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            try {
                JSONObject c = channels.update(rest, d.optString("name", ""),
                        d.optString("baseUrl", ""), d.optString("apiKey", ""),
                        d.optString("model", ""), d.optJSONArray("models"),
                        d.has("providerId") ? d.optString("providerId", "") : null);
                if (c == null) return err(400, "内置模型不可编辑，或渠道不存在");
                return json(200, new JSONObject().put("channel", c));
            } catch (JSONException e) { return err(400, "update failed"); }
        }
        if ("DELETE".equals(method)) {
            if (!channels.delete(rest)) return err(400, "内置模型不可删除，或渠道不存在");
            return okJson();
        }
        return err(405, "method not allowed");
    }

    private Response fetchModels(String id) {
        JSONObject c = channels.find(id);
        if (c == null) return err(404, "channel not found");
        if (Channels.BUILTIN_ID.equals(id)) {
            JSONObject o = new JSONObject();
            try { o.put("models", new JSONArray().put(Channels.BUILTIN_NAME)); } catch (JSONException ignored) {}
            return json(200, o);
        }
        Response r = requestModels(c.optString("baseUrl", ""), c.optString("apiKey", ""));
        if (r.code != 200) return r;
        try {
            JSONArray pulled = new JSONObject(new String(r.body, UTF8)).optJSONArray("models");
            JSONArray merged = channels.mergeModels(id, pulled);
            return json(200, new JSONObject().put("models", merged));
        } catch (Exception e) { return r; }
    }

    private Response probeModels(String method, byte[] body) {
        if (!"POST".equals(method)) return err(405, "method not allowed");
        JSONObject d = parse(body);
        if (d == null) return err(400, "bad json");
        String base = d.optString("baseUrl", "");
        while (base.endsWith("/")) base = base.substring(0, base.length() - 1);
        if (base.length() == 0) return err(400, "请先填写 Base URL");
        return requestModels(base, d.optString("apiKey", ""));
    }

    private Response requestModels(String base, String key) {
        if (base.length() == 0) return err(400, "请先填写 Base URL");
        String url = Upstream.modelsUrl(base);
        try {
            HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);
            if (key.length() > 0) conn.setRequestProperty("Authorization", "Bearer " + key);
            int code = conn.getResponseCode();
            InputStream inStream = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String raw = readAllAsString(inStream);
            conn.disconnect();
            if (code < 200 || code >= 300) {
                logger.warn("UPSTREAM", "Model probe failed HTTP " + code + " at " + url);
                return err(400, "拉取模型失败: HTTP " + code + "（请求地址 " + url + "）");
            }
            JSONObject root = new JSONObject(raw);
            JSONArray data = root.optJSONArray("data");
            JSONArray names = new JSONArray();
            if (data != null) {
                for (int i = 0; i < data.length(); i++) {
                    JSONObject m = data.optJSONObject(i);
                    if (m != null) {
                        String mid = m.optString("id", "");
                        if (mid.length() > 0) names.put(mid);
                    }
                }
            }
            return json(200, new JSONObject().put("models", names));
        } catch (Exception e) {
            logger.error("UPSTREAM", "Model probe exception at " + url, e);
            return err(400, "拉取模型失败: " + e.getMessage() + "（请求地址 " + url + "）");
        }
    }

    private static String readAllAsString(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[4096];
        int n;
        while ((n = in.read(b)) != -1) out.write(b, 0, n);
        in.close();
        return new String(out.toByteArray(), UTF8);
    }

    private Response prefsRoute(String method, byte[] body) {
        if ("GET".equals(method)) return json(200, configStore.readPrefsJson());
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            if (d.has("theme")) {
                String t = d.optString("theme", "");
                if (!"light".equals(t) && !"dark".equals(t)) {
                    return err(400, "theme must be light or dark");
                }
            }
            if (!configStore.mergeAndWritePrefs(d)) return err(500, "save failed");
            return json(200, configStore.readPrefsJson());
        }
        return err(405, "method not allowed");
    }

    private Response skillsRoute(String method, String rest, byte[] body) {
        if (skills == null) return err(404, "skills not available");
        if (rest == null || rest.length() == 0) {
            if ("GET".equals(method)) {
                JSONObject o = new JSONObject();
                try { o.put("skills", skills.publicJson()); } catch (JSONException ignored) {}
                return json(200, o);
            }
            if ("POST".equals(method)) {
                JSONObject d = parse(body);
                if (d == null) return err(400, "bad json");
                String name = d.optString("name", "").trim();
                if (name.length() == 0) return err(400, "name required");
                String prompt = d.optString("prompt", "").trim();
                if (prompt.length() == 0) return err(400, "prompt required");
                try {
                    if (skills.nameExists(name, null)) return err(409, "name exists");
                    JSONObject s = skills.create(name, d.optString("note", ""), prompt);
                    return json(201, new JSONObject().put("skill", s));
                } catch (JSONException e) { return err(400, "create failed"); }
            }
            return err(405, "method not allowed");
        }
        if ("PUT".equals(method)) {
            JSONObject d = parse(body);
            if (d == null) return err(400, "bad json");
            String name = d.optString("name", "").trim();
            if (name.length() == 0) return err(400, "name required");
            String prompt = d.optString("prompt", "").trim();
            if (prompt.length() == 0) return err(400, "prompt required");
            try {
                if (skills.nameExists(name, rest)) return err(409, "name exists");
                JSONObject s = skills.update(rest, name, d.optString("note", ""), prompt);
                if (s == null) return err(404, "skill not found");
                return json(200, new JSONObject().put("skill", s));
            } catch (JSONException e) { return err(400, "update failed"); }
        }
        if ("DELETE".equals(method)) {
            if (!skills.delete(rest)) return err(404, "skill not found");
            return okJson();
        }
        return err(405, "method not allowed");
    }
}