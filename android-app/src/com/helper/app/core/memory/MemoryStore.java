package com.helper.app.core.memory;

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
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Operit 风格长期记忆引擎（纯 JVM 本地持久化，memories.json）。
 * 支持 AI 通过 save_memory / search_memory 自主沉淀跨会话记忆，
 * 并在每轮对话前自动按关键词与标签相关性召回 Top-K 记忆注入上下文。
 */
public final class MemoryStore {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private static final int MAX_MEMORIES = 200;

    private final File file;
    private final AppLogger logger;
    private final List<JSONObject> items = new ArrayList<JSONObject>();

    public MemoryStore(File dataDir, AppLogger logger) {
        this.file = new File(dataDir, "memories.json");
        this.logger = logger;
        load();
    }

    public synchronized JSONArray listJson() {
        JSONArray out = new JSONArray();
        for (int i = 0; i < items.size(); i++) out.put(items.get(i));
        return out;
    }

    public synchronized int count() {
        return items.size();
    }

    public synchronized JSONObject saveMemory(String title, String content, String tags) {
        String t = title == null ? "" : title.trim();
        String c = content == null ? "" : content.trim();
        String tg = tags == null ? "" : tags.trim();
        if (t.length() == 0 && c.length() == 0) return null;
        if (t.length() == 0) t = c.length() > 20 ? c.substring(0, 20) : c;
        if (c.length() > 1500) c = c.substring(0, 1500);

        long now = System.currentTimeMillis();
        // 同标题去重更新
        for (int i = 0; i < items.size(); i++) {
            JSONObject old = items.get(i);
            if (t.equalsIgnoreCase(old.optString("title", ""))) {
                try {
                    old.put("content", c);
                    if (tg.length() > 0) old.put("tags", tg);
                    old.put("updatedAt", now);
                    saveToDisk();
                    if (logger != null) logger.info("MEMORY", "Updated memory: " + t);
                    return old;
                } catch (JSONException ignored) {}
            }
        }

        JSONObject m = new JSONObject();
        try {
            m.put("id", "mem_" + now + "_" + (items.size() + 1));
            m.put("title", t);
            m.put("content", c);
            m.put("tags", tg);
            m.put("updatedAt", now);
            m.put("hits", 0);
        } catch (JSONException ignored) {}
        items.add(0, m);
        while (items.size() > MAX_MEMORIES) items.remove(items.size() - 1);
        saveToDisk();
        if (logger != null) logger.info("MEMORY", "Saved new memory: " + t);
        return m;
    }

    public synchronized JSONObject updateMemory(String id, String title, String content, String tags) {
        if (id == null || id.trim().length() == 0) return null;
        String t = title == null ? "" : title.trim();
        String c = content == null ? "" : content.trim();
        String tg = tags == null ? "" : tags.trim();
        if (c.length() > 1500) c = c.substring(0, 1500);
        for (int i = 0; i < items.size(); i++) {
            JSONObject old = items.get(i);
            if (!id.equals(old.optString("id", ""))) continue;
            try {
                if (t.length() > 0) old.put("title", t);
                old.put("content", c);
                old.put("tags", tg);
                old.put("updatedAt", System.currentTimeMillis());
                saveToDisk();
                return old;
            } catch (JSONException ignored) {}
        }
        return null;
    }

    public synchronized boolean delete(String id) {
        if (id == null || id.length() == 0) return false;
        for (int i = 0; i < items.size(); i++) {
            if (id.equals(items.get(i).optString("id", ""))) {
                items.remove(i);
                saveToDisk();
                return true;
            }
        }
        return false;
    }

    public synchronized JSONArray search(String query, int limit) {
        List<Scored> scored = scoreAll(query);
        JSONArray out = new JSONArray();
        int max = limit <= 0 ? 5 : limit;
        for (int i = 0; i < scored.size() && out.length() < max; i++) {
            if (scored.get(i).score > 0 || (query == null || query.trim().length() == 0)) {
                out.put(scored.get(i).item);
            }
        }
        return out;
    }

    /**
     * 每轮对话自动召回与当前问题最相关的长期记忆文本（若无相关记忆返回空串，绝不浪费 Token）。
     */
    public synchronized String recallForPrompt(String userPrompt, int topK) {
        if (items.isEmpty() || userPrompt == null || userPrompt.trim().length() < 2) return "";
        List<Scored> scored = scoreAll(userPrompt);
        StringBuilder sb = new StringBuilder();
        int picked = 0;
        for (int i = 0; i < scored.size() && picked < topK; i++) {
            Scored sc = scored.get(i);
            if (sc.score <= 0) break;
            JSONObject m = sc.item;
            sb.append("- 【").append(m.optString("title", "")).append("】")
              .append(m.optString("content", ""));
            String tg = m.optString("tags", "");
            if (tg.length() > 0) sb.append("（标签：").append(tg).append("）");
            sb.append("\n");
            picked++;
        }
        return sb.toString().trim();
    }

    private static final class Scored {
        final JSONObject item;
        final int score;
        Scored(JSONObject item, int score) { this.item = item; this.score = score; }
    }

    private List<Scored> scoreAll(String query) {
        List<Scored> out = new ArrayList<Scored>();
        String q = query == null ? "" : query.trim().toLowerCase(Locale.US);
        List<String> tokens = tokenize(q);

        for (int i = 0; i < items.size(); i++) {
            JSONObject m = items.get(i);
            String title = m.optString("title", "").toLowerCase(Locale.US);
            String content = m.optString("content", "").toLowerCase(Locale.US);
            String tags = m.optString("tags", "").toLowerCase(Locale.US);
            int score = 0;
            if (q.length() >= 2) {
                if (title.indexOf(q) >= 0) score += 10;
                if (tags.indexOf(q) >= 0) score += 8;
                if (content.indexOf(q) >= 0) score += 5;
            }
            for (int k = 0; k < tokens.size(); k++) {
                String tk = tokens.get(k);
                if (tk.length() < 2) continue;
                if (title.indexOf(tk) >= 0) score += 4;
                if (tags.indexOf(tk) >= 0) score += 3;
                if (content.indexOf(tk) >= 0) score += 2;
            }
            out.add(new Scored(m, score));
        }

        Collections.sort(out, new Comparator<Scored>() {
            public int compare(Scored a, Scored b) {
                if (b.score != a.score) return b.score - a.score;
                long ta = a.item.optLong("updatedAt", 0);
                long tb = b.item.optLong("updatedAt", 0);
                return tb > ta ? 1 : (tb < ta ? -1 : 0);
            }
        });
        return out;
    }

    /** 中英文双字切词 + 空格分词，适配移动端纯 JVM 零依赖召回。 */
    private static List<String> tokenize(String s) {
        List<String> list = new ArrayList<String>();
        if (s == null || s.length() == 0) return list;
        String[] parts = s.split("[\\s,，。！？!?、;；:：()（）\\[\\]]+");
        for (int i = 0; i < parts.length; i++) {
            String p = parts[i].trim();
            if (p.length() < 2) continue;
            list.add(p);
            // 对较长中文短语提取 2-gram 提高召回率
            if (p.length() >= 4 && p.length() <= 16) {
                for (int j = 0; j < p.length() - 1; j += 2) {
                    list.add(p.substring(j, j + 2));
                }
            }
        }
        return list;
    }

    private void load() {
        items.clear();
        if (!file.exists()) return;
        try {
            FileInputStream fis = new FileInputStream(file);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) out.write(buf, 0, n);
            fis.close();
            JSONArray arr = new JSONArray(new String(out.toByteArray(), UTF8));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null) items.add(o);
            }
        } catch (Exception ignored) {}
    }

    private void saveToDisk() {
        try {
            File parent = file.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            File tmp = new File(file.getAbsolutePath() + ".tmp");
            Writer w = new OutputStreamWriter(new FileOutputStream(tmp), UTF8);
            try { w.write(listJson().toString()); } finally { w.close(); }
            if (file.exists() && !file.delete()) { /* ignore */ }
            if (!tmp.renameTo(file)) {
                Writer w2 = new OutputStreamWriter(new FileOutputStream(file), UTF8);
                try { w2.write(listJson().toString()); } finally { w2.close(); }
                tmp.delete();
            }
        } catch (Exception ignored) {}
    }
}
