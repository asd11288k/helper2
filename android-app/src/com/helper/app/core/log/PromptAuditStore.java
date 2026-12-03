package com.helper.app.core.log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.Charset;

/**
 * 提示词与对话审计留档（兼容既有 prompt_log.jsonl 契约，并扩展 token 估算与状态元数据）。
 */
public final class PromptAuditStore {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MAX_RECORDS = 20;

    private final File file;

    public PromptAuditStore(File dataDir) {
        this.file = new File(dataDir, "prompt_log.jsonl");
    }

    public synchronized JSONArray list() {
        JSONArray items = new JSONArray();
        try {
            if (file.exists()) {
                String all = readFileUtf8(file);
                String[] lines = all.split("\n");
                int from = Math.max(0, lines.length - MAX_RECORDS);
                for (int i = from; i < lines.length; i++) {
                    String line = lines[i].trim();
                    if (line.length() == 0) continue;
                    try {
                        items.put(new JSONObject(line));
                    } catch (JSONException ignored) {}
                }
            }
        } catch (Exception ignored) {}
        return items;
    }

    public synchronized boolean clear() {
        if (!file.exists()) return true;
        return file.delete();
    }

    public synchronized void record(
            String sessionId,
            String protocol,
            String systemPrompt,
            JSONArray segments,
            JSONArray messages,
            String setting,
            String prompt,
            JSONArray hist,
            String channelId,
            String model) {
        try {
            File parent = file.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();

            JSONObject o = new JSONObject();
            o.put("ts", System.currentTimeMillis());
            o.put("session", sessionId == null ? "" : sessionId);
            o.put("channel", channelId == null ? "" : channelId);
            o.put("model", model == null ? "" : model);
            o.put("protocol", protocol == null ? "openai" : protocol);
            o.put("system", systemPrompt == null ? "" : systemPrompt);
            o.put("segments", segments == null ? new JSONArray() : segments);
            o.put("messages", messages == null ? new JSONArray() : messages);
            o.put("setting", setting == null ? "" : setting);
            o.put("prompt", prompt == null ? "" : prompt);
            o.put("history", hist == null ? new JSONArray() : new JSONArray(hist.toString()));
            o.put("estimatedTokens", estimateTokens(systemPrompt, prompt, hist));

            FileOutputStream fos = new FileOutputStream(file, true);
            try {
                fos.write((o.toString() + "\n").getBytes(UTF8));
            } finally {
                fos.close();
            }

            trimToMax();
        } catch (Exception ignored) {
            /* 审计留档失败绝不影响聊天主链路 */
        }
    }

    public static int estimateTextTokens(String s) {
        if (s == null || s.length() == 0) return 0;
        double sum = 0.0;
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            if (ch >= 0x4E00 && ch <= 0x9FFF) sum += 0.67;
            else if (ch > 0x7F) sum += 0.75;
            else sum += 0.27;
        }
        return Math.max(1, (int) Math.ceil(sum));
    }

    public static int estimateTokens(String systemPrompt, String prompt, JSONArray hist) {
        int total = estimateTextTokens(systemPrompt) + estimateTextTokens(prompt);
        if (hist != null) {
            for (int i = 0; i < hist.length(); i++) {
                JSONObject m = hist.optJSONObject(i);
                if (m != null) total += estimateTextTokens(m.optString("content", ""));
            }
        }
        return Math.max(1, total);
    }

    public synchronized void updateLastTokens(String sessionId, int promptTokens, int completionTokens, int totalTokens, boolean exact) {
        try {
            if (!file.exists()) return;
            String all = readFileUtf8(file);
            String[] lines = all.split("\n");
            int targetIdx = -1;
            for (int i = lines.length - 1; i >= 0; i--) {
                String ln = lines[i].trim();
                if (ln.length() == 0) continue;
                try {
                    JSONObject o = new JSONObject(ln);
                    if (sessionId == null || sessionId.length() == 0 || sessionId.equals(o.optString("session", ""))) {
                        targetIdx = i;
                        o.put("promptTokens", Math.max(0, promptTokens));
                        o.put("completionTokens", Math.max(0, completionTokens));
                        o.put("totalTokens", totalTokens > 0 ? totalTokens : (Math.max(0, promptTokens) + Math.max(0, completionTokens)));
                        o.put("usageExact", exact);
                        lines[i] = o.toString();
                        break;
                    }
                } catch (JSONException ignored) {}
            }
            if (targetIdx < 0) return;
            FileOutputStream fos = new FileOutputStream(file, false);
            try {
                for (int i = 0; i < lines.length; i++) {
                    if (lines[i].trim().length() > 0) fos.write((lines[i].trim() + "\n").getBytes(UTF8));
                }
            } finally {
                fos.close();
            }
        } catch (Exception ignored) {}
    }

    private void trimToMax() throws Exception {
        String all = readFileUtf8(file);
        String[] lines = all.split("\n");
        int from = Math.max(0, lines.length - MAX_RECORDS);
        if (from <= 0) return;
        FileOutputStream cut = new FileOutputStream(file, false);
        try {
            for (int i = from; i < lines.length; i++) {
                if (lines[i].trim().length() > 0) {
                    cut.write((lines[i] + "\n").getBytes(UTF8));
                }
            }
        } finally {
            cut.close();
        }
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
