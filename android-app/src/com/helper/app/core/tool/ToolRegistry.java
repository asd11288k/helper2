package com.helper.app.core.tool;

import com.helper.app.core.log.AppLogger;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/**
 * Operit 风格统一工具注册表与权限控制中心（支持插件工具动态热插拔）。
 */
public final class ToolRegistry {
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final List<ToolDefinition> definitions = new ArrayList<ToolDefinition>();
    private final Map<String, ToolExecutor> executors = new HashMap<String, ToolExecutor>();
    private final Map<String, String> permissions = new HashMap<String, String>();
    private final File permFile;
    private final AppLogger logger;

    public ToolRegistry(File dataDir, AppLogger logger) {
        this.permFile = dataDir == null ? null : new File(dataDir, "tool_perms.json");
        this.logger = logger;
        loadPermissions();
    }

    public synchronized void register(ToolDefinition def, ToolExecutor executor) {
        if (def == null || def.id.length() == 0 || executor == null) return;
        for (int i = 0; i < definitions.size(); i++) {
            if (def.id.equals(definitions.get(i).id)) {
                definitions.set(i, def);
                executors.put(def.id, executor);
                return;
            }
        }
        definitions.add(def);
        executors.put(def.id, executor);
    }

    public synchronized void unregisterByCategory(String category) {
        if (category == null) return;
        for (int i = definitions.size() - 1; i >= 0; i--) {
            if (category.equals(definitions.get(i).category)) {
                String id = definitions.get(i).id;
                definitions.remove(i);
                executors.remove(id);
            }
        }
    }

    public synchronized String permissionOf(String toolId) {
        if (permissions.containsKey(toolId)) return permissions.get(toolId);
        for (int i = 0; i < definitions.size(); i++) {
            if (definitions.get(i).id.equals(toolId)) {
                return definitions.get(i).defaultPermission;
            }
        }
        return ToolDefinition.PERM_AUTO;
    }

    public synchronized boolean setPermission(String toolId, String perm) {
        if (toolId == null || toolId.length() == 0) return false;
        String p = ToolDefinition.PERM_DENY.equals(perm) ? ToolDefinition.PERM_DENY : ToolDefinition.PERM_AUTO;
        permissions.put(toolId, p);
        savePermissions();
        if (logger != null) logger.info("TOOL", "Tool permission updated: " + toolId + "=" + p);
        return true;
    }

    public synchronized JSONArray listJson() {
        JSONArray out = new JSONArray();
        for (int i = 0; i < definitions.size(); i++) {
            ToolDefinition d = definitions.get(i);
            out.put(d.toJson(permissionOf(d.id)));
        }
        return out;
    }

    public synchronized int count() {
        return definitions.size();
    }

    public JSONObject execute(String toolId, JSONObject args) {
        ToolExecutor exec;
        String perm;
        synchronized (this) {
            exec = executors.get(toolId);
            perm = permissionOf(toolId);
        }
        if (exec == null) {
            return errJson("未知工具: " + toolId);
        }
        if (ToolDefinition.PERM_DENY.equals(perm)) {
            if (logger != null) logger.warn("TOOL", "Tool blocked by permission policy: " + toolId);
            return errJson("工具 [" + toolId + "] 已被权限策略禁用，请在工具页开启后再试。");
        }
        long t0 = System.currentTimeMillis();
        try {
            JSONObject res = exec.execute(args == null ? new JSONObject() : args);
            if (res == null) res = new JSONObject();
            if (!res.has("ok")) res.put("ok", !res.has("error"));
            if (logger != null) {
                JSONObject meta = new JSONObject();
                try {
                    meta.put("tool", toolId)
                        .put("ok", res.optBoolean("ok", false))
                        .put("elapsedMs", System.currentTimeMillis() - t0);
                } catch (JSONException ignored) {}
                logger.info("TOOL", "Executed tool " + toolId, meta);
            }
            return res;
        } catch (Exception e) {
            if (logger != null) logger.error("TOOL", "Tool execution failed: " + toolId, e);
            return errJson(e.getMessage() == null ? e.getClass().getSimpleName() : e.getMessage());
        }
    }

    private static JSONObject errJson(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false).put("error", msg); } catch (JSONException ignored) {}
        return o;
    }

    private void loadPermissions() {
        if (permFile == null || !permFile.exists()) return;
        try {
            FileInputStream fis = new FileInputStream(permFile);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[2048];
            int n;
            while ((n = fis.read(buf)) != -1) out.write(buf, 0, n);
            fis.close();
            JSONObject o = new JSONObject(new String(out.toByteArray(), UTF8));
            Iterator<String> it = o.keys();
            while (it.hasNext()) {
                String k = it.next();
                permissions.put(k, o.optString(k, ToolDefinition.PERM_AUTO));
            }
        } catch (Exception ignored) {}
    }

    private void savePermissions() {
        if (permFile == null) return;
        try {
            File parent = permFile.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            JSONObject o = new JSONObject();
            for (Map.Entry<String, String> e : permissions.entrySet()) {
                o.put(e.getKey(), e.getValue());
            }
            Writer w = new OutputStreamWriter(new FileOutputStream(permFile), UTF8);
            try { w.write(o.toString()); } finally { w.close(); }
        } catch (Exception ignored) {}
    }
}
