package com.helper.app.core.log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Operit 风格结构化运行时日志器（纯 JVM / Android API 21+ 兼容）。
 * 支持分级（DEBUG/INFO/WARN/ERROR）、模块标签、自动密钥脱敏、内存环形缓冲与 JSONL 落盘轮转。
 */
public final class AppLogger {
    public static final String LEVEL_DEBUG = "DEBUG";
    public static final String LEVEL_INFO = "INFO";
    public static final String LEVEL_WARN = "WARN";
    public static final String LEVEL_ERROR = "ERROR";

    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MEMORY_MAX = 200;
    private static final int FILE_MAX_LINES = 400;
    private static final Pattern BEARER_PATTERN =
            Pattern.compile("(?i)(Bearer\\s+)[A-Za-z0-9._\\-]{8,}");
    private static final Pattern API_KEY_PATTERN =
            Pattern.compile("(?i)(\"(?:apiKey|api_key|authorization|x-api-key|token)\"\\s*:\\s*\")([^\"]{6,})(\")");

    private final File logFile;
    private final List<JSONObject> ring = new ArrayList<JSONObject>();

    public AppLogger(File dataDir) {
        this.logFile = dataDir == null ? null : new File(dataDir, "runtime_log.jsonl");
        loadTailFromDisk();
    }

    public void debug(String tag, String message) {
        log(LEVEL_DEBUG, tag, message, null);
    }

    public void info(String tag, String message) {
        log(LEVEL_INFO, tag, message, null);
    }

    public void info(String tag, String message, JSONObject meta) {
        log(LEVEL_INFO, tag, message, meta);
    }

    public void warn(String tag, String message) {
        log(LEVEL_WARN, tag, message, null);
    }

    public void warn(String tag, String message, JSONObject meta) {
        log(LEVEL_WARN, tag, message, meta);
    }

    public void error(String tag, String message, Throwable err) {
        JSONObject meta = new JSONObject();
        try {
            if (err != null) {
                meta.put("exception", err.getClass().getSimpleName());
                meta.put("detail", sanitize(err.getMessage()));
            }
        } catch (JSONException ignored) {}
        log(LEVEL_ERROR, tag, message, meta);
    }

    public void error(String tag, String message, JSONObject meta) {
        log(LEVEL_ERROR, tag, message, meta);
    }

    public synchronized void log(String level, String tag, String message, JSONObject meta) {
        long now = System.currentTimeMillis();
        JSONObject entry = new JSONObject();
        try {
            entry.put("ts", now);
            entry.put("time", formatTime(now));
            entry.put("level", normalizeLevel(level));
            entry.put("tag", tag == null ? "CORE" : tag);
            entry.put("message", sanitize(message));
            if (meta != null && meta.length() > 0) {
                entry.put("meta", sanitizeJson(meta));
            }
        } catch (JSONException ignored) {
            return;
        }
        ring.add(entry);
        while (ring.size() > MEMORY_MAX) {
            ring.remove(0);
        }
        appendToDisk(entry);
    }

    public synchronized JSONArray query(String levelFilter, String tagFilter, int limit) {
        JSONArray out = new JSONArray();
        int max = limit <= 0 ? 100 : Math.min(limit, MEMORY_MAX);
        String lf = levelFilter == null ? "" : levelFilter.trim().toUpperCase(Locale.US);
        String tf = tagFilter == null ? "" : tagFilter.trim().toUpperCase(Locale.US);
        List<JSONObject> matched = new ArrayList<JSONObject>();
        for (int i = 0; i < ring.size(); i++) {
            JSONObject item = ring.get(i);
            if (lf.length() > 0 && !lf.equals(item.optString("level", ""))) continue;
            if (tf.length() > 0 && !tf.equals(item.optString("tag", "").toUpperCase(Locale.US))) continue;
            matched.add(item);
        }
        int start = Math.max(0, matched.size() - max);
        for (int i = start; i < matched.size(); i++) {
            out.put(matched.get(i));
        }
        return out;
    }

    public synchronized boolean clear() {
        ring.clear();
        if (logFile == null || !logFile.exists()) return true;
        return logFile.delete();
    }

    public synchronized int count() {
        return ring.size();
    }

    public static String sanitize(String input) {
        if (input == null) return "";
        String s = BEARER_PATTERN.matcher(input).replaceAll("$1***");
        s = API_KEY_PATTERN.matcher(s).replaceAll("$1***$3");
        if (s.length() > 2000) {
            s = s.substring(0, 2000) + "...";
        }
        return s;
    }

    private static JSONObject sanitizeJson(JSONObject meta) {
        try {
            return new JSONObject(sanitize(meta.toString()));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private static String normalizeLevel(String level) {
        if (level == null) return LEVEL_INFO;
        String up = level.trim().toUpperCase(Locale.US);
        if (LEVEL_DEBUG.equals(up) || LEVEL_INFO.equals(up)
                || LEVEL_WARN.equals(up) || LEVEL_ERROR.equals(up)) {
            return up;
        }
        return LEVEL_INFO;
    }

    private static String formatTime(long ts) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US);
        return sdf.format(new Date(ts));
    }

    private void loadTailFromDisk() {
        if (logFile == null || !logFile.exists()) return;
        try {
            String all = readFileUtf8(logFile);
            String[] lines = all.split("\n");
            int start = Math.max(0, lines.length - MEMORY_MAX);
            for (int i = start; i < lines.length; i++) {
                String line = lines[i].trim();
                if (line.length() == 0) continue;
                try {
                    ring.add(new JSONObject(line));
                } catch (JSONException ignored) {}
            }
        } catch (Exception ignored) {}
    }

    private void appendToDisk(JSONObject entry) {
        if (logFile == null) return;
        try {
            File parent = logFile.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            FileOutputStream fos = new FileOutputStream(logFile, true);
            try {
                fos.write((entry.toString() + "\n").getBytes(UTF8));
            } finally {
                fos.close();
            }
            if (logFile.length() > 256 * 1024) {
                trimDiskFile();
            }
        } catch (Exception ignored) {}
    }

    private void trimDiskFile() {
        if (logFile == null || !logFile.exists()) return;
        try {
            String all = readFileUtf8(logFile);
            String[] lines = all.split("\n");
            int start = Math.max(0, lines.length - FILE_MAX_LINES);
            if (start <= 0) return;
            FileOutputStream fos = new FileOutputStream(logFile, false);
            try {
                for (int i = start; i < lines.length; i++) {
                    String line = lines[i].trim();
                    if (line.length() > 0) {
                        fos.write((line + "\n").getBytes(UTF8));
                    }
                }
            } finally {
                fos.close();
            }
        } catch (Exception ignored) {}
    }

    private static String readFileUtf8(File f) throws Exception {
        FileInputStream fis = new FileInputStream(f);
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) out.write(buf, 0, n);
            return new String(out.toByteArray(), UTF8);
        } finally {
            fis.close();
        }
    }
}
