package com.helper.app.core.config;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.Charset;
import java.util.Iterator;
import java.util.Locale;

/**
 * 统一原子化配置存储层：收口 prefs.json / profile.json / promptOverride.json，
 * 保证并发安全、保留所有扩展键不被覆盖，并向动态提示词引擎提供统一配置读取口。
 */
public final class ConfigStore {
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final File dataDir;

    public ConfigStore(File dataDir) {
        this.dataDir = dataDir;
    }

    public File dataDir() {
        return dataDir;
    }

    public File prefsFile() {
        return new File(dataDir, "prefs.json");
    }

    public File profileFile() {
        return new File(dataDir, "profile.json");
    }

    public File promptOverrideFile() {
        return new File(dataDir, "promptOverride.json");
    }

    public static String normalizeEffort(String e) {
        String s = e == null ? "" : e.trim().toLowerCase(Locale.US);
        if ("low".equals(s) || "medium".equals(s) || "high".equals(s)
                || "xhigh".equals(s) || "max".equals(s)) {
            return s;
        }
        return "high";
    }

    public synchronized JSONObject readPrefsJson() {
        JSONObject raw = readJsonObject(prefsFile());
        JSONObject out = new JSONObject();
        try {
            // 先拷贝所有既有键（天然保护所有扩展键不被丢弃）
            Iterator<String> it = raw.keys();
            while (it.hasNext()) {
                String k = it.next();
                out.put(k, raw.opt(k));
            }
            String theme = raw.optString("theme", "light");
            if (!"light".equals(theme) && !"dark".equals(theme)) theme = "light";
            out.put("theme", theme);
            out.put("lastChannelId", raw.optString("lastChannelId", ""));
            out.put("lastModel", raw.optString("lastModel", ""));
            // 文件不存在时默认全开；文件存在时尊重显式存储值
            boolean exists = prefsFile().exists();
            out.put("stream", exists ? raw.optBoolean("stream", false) : true);
            out.put("agentLoop", raw.optBoolean("agentLoop", true));
            out.put("showThink", raw.optBoolean("showThink", true));
            out.put("showTiming", raw.optBoolean("showTiming", true));
            out.put("showTokens", raw.optBoolean("showTokens", false));
            out.put("reasoningEffort", normalizeEffort(raw.optString("reasoningEffort", "high")));
            out.put("reasoningParam", raw.optBoolean("reasoningParam", true));
            out.put("userProfileOn", raw.optBoolean("userProfileOn", true));
            out.put("reasoningParamOn", raw.optBoolean("reasoningParamOn", false));
            out.put("showToolCalls", raw.optBoolean("showToolCalls", false));
            out.put("testMode", raw.optBoolean("testMode", false));
            out.put("promptViewerOn", raw.optBoolean("promptViewerOn", false));
            out.put("promptHistoryOn", raw.optBoolean("promptHistoryOn", false));
            out.put("accentColor", raw.optString("accentColor", ""));
        } catch (JSONException ignored) {}
        return out;
    }

    public synchronized boolean mergeAndWritePrefs(JSONObject patch) {
        if (patch == null) return false;
        JSONObject merged = readPrefsJson();
        try {
            Iterator<String> it = patch.keys();
            while (it.hasNext()) {
                String k = it.next();
                if ("theme".equals(k)) {
                    String t = patch.optString(k, "light");
                    if (!"light".equals(t) && !"dark".equals(t)) return false;
                    merged.put(k, t);
                } else if ("reasoningEffort".equals(k)) {
                    merged.put(k, normalizeEffort(patch.optString(k, "high")));
                } else {
                    merged.put(k, patch.opt(k));
                }
            }
            return writeJsonAtomic(prefsFile(), merged);
        } catch (Exception e) {
            return false;
        }
    }

    public synchronized boolean prefBoolean(String key, boolean defaultValue) {
        JSONObject raw = readJsonObject(prefsFile());
        return raw.has(key) ? raw.optBoolean(key, defaultValue) : defaultValue;
    }

    public synchronized String prefString(String key, String defaultValue) {
        JSONObject raw = readJsonObject(prefsFile());
        return raw.has(key) ? raw.optString(key, defaultValue) : defaultValue;
    }

    public synchronized void rememberLastChannel(String channelId, String model) {
        JSONObject cur = readPrefsJson();
        String cid = channelId == null ? "" : channelId.trim();
        String m = model == null ? "" : model.trim();
        if (cid.equals(cur.optString("lastChannelId", ""))
                && m.equals(cur.optString("lastModel", ""))) {
            return;
        }
        JSONObject patch = new JSONObject();
        try {
            patch.put("lastChannelId", cid).put("lastModel", m);
            mergeAndWritePrefs(patch);
        } catch (JSONException ignored) {}
    }

    public synchronized JSONObject readProfile() {
        JSONObject raw = readJsonObject(profileFile());
        JSONObject out = new JSONObject();
        try {
            out.put("content", raw.optString("content", ""));
            out.put("enabled", raw.optBoolean("enabled", true));
        } catch (JSONException ignored) {}
        return out;
    }

    public synchronized boolean writeProfile(String content, boolean enabled) {
        JSONObject o = new JSONObject();
        try {
            o.put("content", content == null ? "" : content);
            o.put("enabled", enabled);
            return writeJsonAtomic(profileFile(), o);
        } catch (Exception e) {
            return false;
        }
    }

    public synchronized String promptOverrideOr(String key, String fallback) {
        File f = promptOverrideFile();
        if (!f.exists()) return fallback;
        JSONObject o = readJsonObject(f);
        return o.has(key) ? o.optString(key, fallback) : fallback;
    }

    public synchronized boolean hasPromptOverride() {
        return promptOverrideFile().exists();
    }

    public synchronized boolean writePromptOverride(String guide, String manual) {
        JSONObject o = new JSONObject();
        try {
            o.put("guide", guide == null ? "" : guide);
            o.put("manual", manual == null ? "" : manual);
            return writeJsonAtomic(promptOverrideFile(), o);
        } catch (Exception e) {
            return false;
        }
    }

    public synchronized boolean clearPromptOverride() {
        File f = promptOverrideFile();
        return !f.exists() || f.delete();
    }

    private static JSONObject readJsonObject(File f) {
        try {
            if (f == null || !f.exists()) return new JSONObject();
            FileInputStream fis = new FileInputStream(f);
            try {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int n;
                while ((n = fis.read(buf)) != -1) out.write(buf, 0, n);
                return new JSONObject(new String(out.toByteArray(), UTF8));
            } finally {
                fis.close();
            }
        } catch (Exception ignored) {
            return new JSONObject();
        }
    }

    private static boolean writeJsonAtomic(File f, JSONObject obj) {
        try {
            File parent = f.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            String text = obj.toString();
            File tmp = new File(f.getAbsolutePath() + ".tmp");
            Writer w = new OutputStreamWriter(new FileOutputStream(tmp), UTF8);
            try {
                w.write(text);
            } finally {
                w.close();
            }
            if (f.exists() && !f.delete()) { /* ignore */ }
            if (!tmp.renameTo(f)) {
                Writer w2 = new OutputStreamWriter(new FileOutputStream(f), UTF8);
                try {
                    w2.write(text);
                } finally {
                    w2.close();
                }
                tmp.delete();
            }
            return true;
        } catch (Exception e) {
            return false;
        }
    }
}
