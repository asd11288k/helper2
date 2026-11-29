package com.helper.app.core.plugin;

import com.helper.app.core.log.AppLogger;
import com.helper.app.core.prompt.PromptContext;
import com.helper.app.core.prompt.PromptHook;
import com.helper.app.core.prompt.PromptSegment;
import com.helper.app.core.prompt.SystemPromptEngine;
import com.helper.app.core.tool.ToolDefinition;
import com.helper.app.core.tool.ToolExecutor;
import com.helper.app.core.tool.ToolRegistry;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

/**
 * Operit 风格轻量插件管理器（ToolPkg-lite）：
 * - 持久化在 plugins.json（首次初始化自动预置 2 个默认关闭的实用示例插件）
 * - 支持热同步到 SystemPromptEngine（PromptHook）与 ToolRegistry（自定义 HTTP 工具）
 */
public final class PluginManager {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final String HOOK_PREFIX = "plugin_";
    private static final String TOOL_CAT_PLUGIN = "plugin";

    private final File file;
    private final AppLogger logger;
    private final List<PluginDefinition> items = new ArrayList<PluginDefinition>();

    public PluginManager(File dataDir, AppLogger logger) {
        this.file = new File(dataDir, "plugins.json");
        this.logger = logger;
        load();
    }

    public synchronized JSONArray listJson() {
        JSONArray arr = new JSONArray();
        for (int i = 0; i < items.size(); i++) {
            arr.put(items.get(i).toJson());
        }
        return arr;
    }

    public synchronized int replaceAll(JSONArray arr) {
        if (arr == null) return 0;
        items.clear();
        java.util.HashSet<String> seenKeys = new java.util.HashSet<String>();
        for (int i = 0; i < arr.length(); i++) {
            PluginDefinition p = PluginDefinition.fromJson(arr.optJSONObject(i));
            if (p == null || p.name.length() == 0) continue;
            String key = (p.toolId != null && p.toolId.length() > 0) ? ("t:" + p.toolId) : ("n:" + p.name);
            if (seenKeys.contains(key)) continue;
            seenKeys.add(key);
            items.add(p);
        }
        save();
        return items.size();
    }

    public synchronized int count() {
        return items.size();
    }

    public synchronized int enabledCount() {
        int c = 0;
        for (int i = 0; i < items.size(); i++) {
            if (items.get(i).enabled) c++;
        }
        return c;
    }

    public synchronized PluginDefinition create(JSONObject d) {
        String id = "plg_" + System.currentTimeMillis() + "_" + (items.size() + 1);
        String name = d.optString("name", "").trim();
        String type = d.optString("type", PluginDefinition.TYPE_PROMPT_HOOK);
        String toolId = d.optString("toolId", "").trim();
        if (PluginDefinition.TYPE_HTTP_TOOL.equals(type) && toolId.length() == 0) {
            toolId = "plugin_" + (items.size() + 1);
        }
        PluginDefinition p = new PluginDefinition(
                id, name, type,
                d.optString("description", "").trim(),
                d.optBoolean("enabled", true),
                d.optString("content", "").trim(),
                toolId,
                d.optString("httpUrl", "").trim(),
                d.optString("httpMethod", "GET"),
                d.optString("paramsSpec", "{}")
        );
        items.add(p);
        save();
        if (logger != null) logger.info("PLUGIN", "Plugin created: " + p.name + " (" + p.type + ")");
        return p;
    }

    public synchronized PluginDefinition update(String id, JSONObject d) {
        for (int i = 0; i < items.size(); i++) {
            PluginDefinition old = items.get(i);
            if (!old.id.equals(id)) continue;
            PluginDefinition next = new PluginDefinition(
                    old.id,
                    d.has("name") ? d.optString("name", old.name).trim() : old.name,
                    d.has("type") ? d.optString("type", old.type) : old.type,
                    d.has("description") ? d.optString("description", old.description).trim() : old.description,
                    d.has("enabled") ? d.optBoolean("enabled", old.enabled) : old.enabled,
                    d.has("content") ? d.optString("content", old.content).trim() : old.content,
                    d.has("toolId") ? d.optString("toolId", old.toolId).trim() : old.toolId,
                    d.has("httpUrl") ? d.optString("httpUrl", old.httpUrl).trim() : old.httpUrl,
                    d.has("httpMethod") ? d.optString("httpMethod", old.httpMethod) : old.httpMethod,
                    d.has("paramsSpec") ? d.optString("paramsSpec", old.paramsSpec) : old.paramsSpec
            );
            items.set(i, next);
            save();
            if (logger != null) logger.info("PLUGIN", "Plugin updated: " + next.name);
            return next;
        }
        return null;
    }

    public synchronized PluginDefinition setEnabled(String id, boolean enabled) {
        for (int i = 0; i < items.size(); i++) {
            PluginDefinition old = items.get(i);
            if (!old.id.equals(id)) continue;
            PluginDefinition next = new PluginDefinition(
                    old.id, old.name, old.type, old.description, enabled,
                    old.content, old.toolId, old.httpUrl, old.httpMethod, old.paramsSpec);
            items.set(i, next);
            save();
            if (logger != null) logger.info("PLUGIN", "Plugin toggled: " + next.name + "=" + enabled);
            return next;
        }
        return null;
    }

    public synchronized boolean delete(String id) {
        for (int i = 0; i < items.size(); i++) {
            if (items.get(i).id.equals(id)) {
                String nm = items.get(i).name;
                items.remove(i);
                save();
                if (logger != null) logger.info("PLUGIN", "Plugin deleted: " + nm);
                return true;
            }
        }
        return false;
    }

    /**
     * 将当前所有已启用插件热同步到动态提示词引擎与工具注册表。
     */
    public synchronized void syncToKernel(SystemPromptEngine promptEngine, ToolRegistry toolRegistry) {
        if (promptEngine != null) {
            promptEngine.clearHooksByPrefix(HOOK_PREFIX);
        }
        if (toolRegistry != null) {
            toolRegistry.unregisterByCategory(TOOL_CAT_PLUGIN);
        }
        int hookPrio = 70;
        for (int i = 0; i < items.size(); i++) {
            final PluginDefinition p = items.get(i);
            if (!p.enabled) continue;
            if (PluginDefinition.TYPE_PROMPT_HOOK.equals(p.type) && promptEngine != null) {
                if (p.content.length() == 0) continue;
                final int prio = hookPrio++;
                promptEngine.registerHook(new PromptHook() {
                    public String id() { return HOOK_PREFIX + p.id; }
                    public void apply(PromptContext ctx, List<PromptSegment> segments) {
                        String rendered = ctx.renderTemplate(p.content);
                        segments.add(new PromptSegment(
                                HOOK_PREFIX + p.id,
                                "插件 · " + p.name,
                                prio,
                                "【插件规则 · " + p.name + "】\n" + rendered));
                    }
                });
            } else if (PluginDefinition.TYPE_HTTP_TOOL.equals(p.type) && toolRegistry != null) {
                if (p.toolId.length() == 0 || p.httpUrl.length() == 0) continue;
                toolRegistry.register(
                        new ToolDefinition(
                                p.toolId, p.name, TOOL_CAT_PLUGIN,
                                p.description.length() > 0 ? p.description : ("自定义 HTTP 插件工具 (" + p.httpMethod + ")"),
                                p.paramsSpec,
                                ToolDefinition.PERM_AUTO),
                        new ToolExecutor() {
                            public JSONObject execute(JSONObject args) throws Exception {
                                return executeHttpPlugin(p, args);
                            }
                        });
            }
        }
    }

    private static JSONObject executeHttpPlugin(PluginDefinition p, JSONObject args) throws Exception {
        String urlStr = p.httpUrl;
        if (args != null) {
            Iterator<String> it = args.keys();
            while (it.hasNext()) {
                String k = it.next();
                String v = String.valueOf(args.opt(k));
                urlStr = urlStr.replace("{{" + k + "}}", URLEncoder.encode(v, "UTF-8"));
            }
        }
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod(p.httpMethod);
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(20000);
        conn.setRequestProperty("User-Agent", "Helper-Operit-Core/2.0");
        if ("POST".equals(p.httpMethod)) {
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            byte[] payload = (args == null ? "{}" : args.toString()).getBytes(UTF8);
            OutputStream os = conn.getOutputStream();
            try { os.write(payload); } finally { os.close(); }
        }
        int code = conn.getResponseCode();
        InputStream in = code >= 400 ? conn.getErrorStream() : conn.getInputStream();
        String body = readStream(in);
        conn.disconnect();
        JSONObject out = new JSONObject();
        out.put("ok", code >= 200 && code < 300);
        out.put("status", code);
        out.put("url", urlStr);
        out.put("body", body.length() > 8000 ? body.substring(0, 8000) + "…（已截断）" : body);
        if (code < 200 || code >= 300) {
            out.put("error", "HTTP " + code);
        }
        return out;
    }

    private static String readStream(InputStream in) throws Exception {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[4096];
        int n;
        while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
        in.close();
        return new String(out.toByteArray(), UTF8);
    }

    private void load() {
        items.clear();
        if (!file.exists()) {
            seedDefaults();
            save();
            return;
        }
        try {
            FileInputStream fis = new FileInputStream(file);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) out.write(buf, 0, n);
            fis.close();
            JSONArray arr = new JSONArray(new String(out.toByteArray(), UTF8));
            boolean changed = false;
            java.util.HashSet<String> seenKeys = new java.util.HashSet<String>();
            for (int i = 0; i < arr.length(); i++) {
                PluginDefinition p = PluginDefinition.fromJson(arr.optJSONObject(i));
                if (p == null || p.id.length() == 0) continue;
                if ("plg_sample_concise".equals(p.id)) { changed = true; continue; }
                String key = (p.toolId != null && p.toolId.length() > 0) ? ("t:" + p.toolId) : ("n:" + p.name);
                if (seenKeys.contains(key)) { changed = true; continue; }
                seenKeys.add(key);
                items.add(p);
            }
            if (changed) save();
        } catch (Exception ignored) {
            seedDefaults();
        }
    }

    private void seedDefaults() {
        items.add(new PluginDefinition(
                "plg_sample_ip",
                "公网 IP 查询",
                PluginDefinition.TYPE_HTTP_TOOL,
                "示例 HTTP 工具插件：开启后为 AI 新增 get_public_ip 工具，可查询当前网络出口公网 IP。",
                false,
                "",
                "get_public_ip",
                "https://api.ipify.org?format=json",
                "GET",
                "{}"));
    }

    private void save() {
        try {
            File parent = file.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            JSONArray arr = listJson();
            File tmp = new File(file.getAbsolutePath() + ".tmp");
            Writer w = new OutputStreamWriter(new FileOutputStream(tmp), UTF8);
            try { w.write(arr.toString()); } finally { w.close(); }
            if (file.exists() && !file.delete()) { /* ignore */ }
            if (!tmp.renameTo(file)) {
                Writer w2 = new OutputStreamWriter(new FileOutputStream(file), UTF8);
                try { w2.write(arr.toString()); } finally { w2.close(); }
                tmp.delete();
            }
        } catch (Exception ignored) {}
    }
}
