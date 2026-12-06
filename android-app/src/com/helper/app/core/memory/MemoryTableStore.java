package com.helper.app.core.memory;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.RandomAccessFile;
import java.io.Writer;
import java.nio.charset.Charset;
import java.util.Iterator;

/** v1.5.1：按 (agentId, sessionId) 独立隔离存储的酒馆风格记忆表格仓库。 */
public final class MemoryTableStore {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private final File file;
    private JSONObject root; // { "agentId::sessionId": [ { id, name, enabled, columns:[], rows:[[]] } ] }

    public MemoryTableStore(File dataDir) {
        this.file = new File(dataDir, "memory_tables.json");
        this.root = load();
    }

    private static String keyOf(String agentId, String sessionId) {
        String a = agentId == null ? "" : agentId.trim();
        String s = (sessionId == null || sessionId.trim().length() == 0) ? "default" : sessionId.trim();
        return a + "::" + s;
    }

    public static JSONArray defaultTables() {
        JSONArray arr = new JSONArray();
        try {
            arr.put(makeTable("t_rel", "人物关系", new String[]{"姓名", "身份/关系", "好感/态度", "当前状态"}));
            arr.put(makeTable("t_evt", "重要事件", new String[]{"时间/阶段", "事件摘要", "影响/结果"}));
            arr.put(makeTable("t_item", "物品与状态", new String[]{"名称", "数量/状态", "备注"}));
            arr.put(makeTable("t_task", "任务与约定", new String[]{"目标/约定", "当前进度", "备注"}));
        } catch (JSONException ignored) {}
        return arr;
    }

    private static JSONObject makeTable(String id, String name, String[] cols) throws JSONException {
        JSONArray cArr = new JSONArray();
        for (int i = 0; i < cols.length; i++) cArr.put(cols[i]);
        return new JSONObject()
                .put("id", id)
                .put("name", name)
                .put("enabled", true)
                .put("columns", cArr)
                .put("rows", new JSONArray());
    }

    public synchronized JSONArray getTables(String agentId, String sessionId) {
        String k = keyOf(agentId, sessionId);
        JSONArray arr = root.optJSONArray(k);
        if (arr == null) {
            arr = defaultTables();
            try { root.put(k, arr); } catch (JSONException ignored) {}
            save();
        }
        try { return new JSONArray(arr.toString()); } catch (JSONException e) { return arr; }
    }

    public synchronized void setTables(String agentId, String sessionId, JSONArray tables) {
        if (tables == null) return;
        String k = keyOf(agentId, sessionId);
        try { root.put(k, new JSONArray(tables.toString())); } catch (JSONException ignored) {}
        save();
    }

    public synchronized void clearSession(String agentId, String sessionId) {
        String k = keyOf(agentId, sessionId);
        if (root.remove(k) != null) save();
    }

    public synchronized void clearAgent(String agentId) {
        if (agentId == null || agentId.trim().length() == 0) return;
        String prefix = agentId.trim() + "::";
        java.util.ArrayList<String> toRemove = new java.util.ArrayList<String>();
        Iterator<String> it = root.keys();
        while (it.hasNext()) {
            String k = it.next();
            if (k != null && k.startsWith(prefix)) toRemove.add(k);
        }
        if (toRemove.size() > 0) {
            for (int i = 0; i < toRemove.size(); i++) root.remove(toRemove.get(i));
            save();
        }
    }

    /** 生成用于注入系统提示词的紧凑 Markdown（仅包含已开启且非空的表格，空表零开销）。 */
    public synchronized String renderMarkdownForPrompt(String agentId, String sessionId) {
        String k = keyOf(agentId, sessionId);
        JSONArray arr = root.optJSONArray(k);
        if (arr == null || arr.length() == 0) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < arr.length(); i++) {
            JSONObject t = arr.optJSONObject(i);
            if (t == null || !t.optBoolean("enabled", true)) continue;
            JSONArray cols = t.optJSONArray("columns");
            JSONArray rows = t.optJSONArray("rows");
            if (cols == null || cols.length() == 0 || rows == null || rows.length() == 0) continue;
            String name = t.optString("name", "表格");
            sb.append("### ").append(name).append("\n| ");
            for (int c = 0; c < cols.length(); c++) sb.append(escCell(cols.optString(c, ""))).append(" | ");
            sb.append("\n| ");
            for (int c = 0; c < cols.length(); c++) sb.append("--- | ");
            sb.append("\n");
            for (int r = 0; r < rows.length(); r++) {
                JSONArray row = rows.optJSONArray(r);
                if (row == null) continue;
                sb.append("| ");
                for (int c = 0; c < cols.length(); c++) sb.append(escCell(row.optString(c, ""))).append(" | ");
                sb.append("\n");
            }
            sb.append("\n");
        }
        return sb.toString().trim();
    }

    private static String escCell(String s) {
        if (s == null) return "";
        return s.replace("\r", "").replace("\n", " ").replace("|", "/").trim();
    }

    public synchronized JSONObject exportAll() {
        try { return new JSONObject(root.toString()); } catch (JSONException e) { return new JSONObject(); }
    }

    public synchronized int replaceAll(JSONObject obj) {
        if (obj == null) return 0;
        JSONObject next = new JSONObject();
        int count = 0;
        Iterator<String> it = obj.keys();
        while (it.hasNext()) {
            String k = it.next();
            JSONArray arr = obj.optJSONArray(k);
            if (arr != null) {
                try { next.put(k, arr); count += arr.length(); } catch (JSONException ignored) {}
            }
        }
        this.root = next;
        save();
        return count;
    }

    private JSONObject load() {
        if (!file.exists()) return new JSONObject();
        try {
            RandomAccessFile raf = new RandomAccessFile(file, "r");
            byte[] b = new byte[(int) raf.length()];
            raf.readFully(b);
            raf.close();
            return new JSONObject(new String(b, UTF8));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    private void save() {
        try {
            File p = file.getParentFile();
            if (p != null) p.mkdirs();
            File tmp = new File(file.getAbsolutePath() + ".tmp");
            String text = root.toString();
            Writer w = new OutputStreamWriter(new FileOutputStream(tmp), UTF8);
            w.write(text);
            w.close();
            if (file.exists()) file.delete();
            if (!tmp.renameTo(file)) {
                Writer w2 = new OutputStreamWriter(new FileOutputStream(file), UTF8);
                w2.write(text);
                w2.close();
                tmp.delete();
            }
        } catch (Exception ignored) {}
    }
}
