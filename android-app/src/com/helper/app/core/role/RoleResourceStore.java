package com.helper.app.core.role;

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
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * 完整版角色卡生态资源存储（v1.3.4，对齐 Operit / SillyTavern 世界书规范）：
 * - 世界书（worldbooks.json）：支持常驻/关键词触发、次级过滤关键词、扫描深度（scanDepth）、
 *   插入位置（after_sys / before_char / after_char）、排序权重（order）、启用开关（enabled）与角色卡绑定。
 *   删除角色卡绝不删除对应世界书。
 * - 提示词插入（prompt_inserts.json）：严格注入在系统提示词正下方。
 */
public final class RoleResourceStore {
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final File wbFile;
    private final File piFile;
    private final List<JSONObject> worldbooks = new ArrayList<JSONObject>();
    private final List<JSONObject> promptInserts = new ArrayList<JSONObject>();

    public RoleResourceStore(File dataDir) {
        this.wbFile = new File(dataDir, "worldbooks.json");
        this.piFile = new File(dataDir, "prompt_inserts.json");
        loadList(wbFile, worldbooks);
        loadList(piFile, promptInserts);
    }

    public synchronized JSONArray listWorldbooks() {
        JSONArray arr = new JSONArray();
        for (int i = 0; i < worldbooks.size(); i++) arr.put(worldbooks.get(i));
        return arr;
    }

    public synchronized JSONObject createWorldbook(JSONObject d) {
        if (d == null) return null;
        String name = d.optString("name", "").trim();
        String content = d.optString("content", "").trim();
        if (name.length() == 0 && content.length() == 0) return null;
        if (name.length() == 0) name = "未命名世界书";
        JSONObject wb = new JSONObject();
        try {
            wb.put("id", "wb_" + System.currentTimeMillis() + "_" + (worldbooks.size() + 1));
            wb.put("name", name);
            wb.put("keywords", d.optString("keywords", "").trim());
            wb.put("secondaryKeywords", d.optString("secondaryKeywords", "").trim());
            wb.put("content", content);
            wb.put("alwaysOn", d.optBoolean("alwaysOn", true));
            wb.put("enabled", d.optBoolean("enabled", true));
            wb.put("position", normalizePos(d.optString("position", "after_char")));
            wb.put("scanDepth", Math.max(1, Math.min(d.optInt("scanDepth", 4), 20)));
            wb.put("order", d.optInt("order", 100));
            wb.put("boundAgentId", d.optString("boundAgentId", "").trim());
            wb.put("boundAgentName", d.optString("boundAgentName", "").trim());
            wb.put("source", d.optString("source", "manual").trim());
            wb.put("updatedAt", System.currentTimeMillis());
        } catch (JSONException ignored) {}
        worldbooks.add(0, wb);
        saveList(wbFile, worldbooks);
        return wb;
    }

    public synchronized JSONObject updateWorldbook(String id, JSONObject d) {
        if (id == null || d == null) return null;
        for (int i = 0; i < worldbooks.size(); i++) {
            JSONObject wb = worldbooks.get(i);
            if (!id.equals(wb.optString("id", ""))) continue;
            try {
                if (d.has("name")) wb.put("name", d.optString("name", wb.optString("name", "")).trim());
                if (d.has("keywords")) wb.put("keywords", d.optString("keywords", "").trim());
                if (d.has("secondaryKeywords")) wb.put("secondaryKeywords", d.optString("secondaryKeywords", "").trim());
                if (d.has("content")) wb.put("content", d.optString("content", "").trim());
                if (d.has("alwaysOn")) wb.put("alwaysOn", d.optBoolean("alwaysOn", true));
                if (d.has("enabled")) wb.put("enabled", d.optBoolean("enabled", true));
                if (d.has("position")) wb.put("position", normalizePos(d.optString("position", "after_char")));
                if (d.has("scanDepth")) wb.put("scanDepth", Math.max(1, Math.min(d.optInt("scanDepth", 4), 20)));
                if (d.has("order")) wb.put("order", d.optInt("order", 100));
                if (d.has("boundAgentId")) wb.put("boundAgentId", d.optString("boundAgentId", "").trim());
                if (d.has("boundAgentName")) wb.put("boundAgentName", d.optString("boundAgentName", "").trim());
                if (d.has("source")) wb.put("source", d.optString("source", "manual").trim());
                wb.put("updatedAt", System.currentTimeMillis());
            } catch (JSONException ignored) {}
            saveList(wbFile, worldbooks);
            return wb;
        }
        return null;
    }

    public synchronized boolean deleteWorldbook(String id) {
        if (id == null) return false;
        for (int i = 0; i < worldbooks.size(); i++) {
            if (id.equals(worldbooks.get(i).optString("id", ""))) {
                worldbooks.remove(i);
                saveList(wbFile, worldbooks);
                return true;
            }
        }
        return false;
    }

    private static String normalizePos(String pos) {
        if ("after_sys".equals(pos) || "before_char".equals(pos) || "after_char".equals(pos)) return pos;
        return "after_char";
    }

    public synchronized String buildWorldbooksText(String agentId, JSONArray extraIds, String userPrompt) {
        return buildWorldbooksText(agentId, extraIds, userPrompt, null, "");
    }

    public synchronized String buildWorldbooksText(
            String agentId, JSONArray extraIds, String userPrompt, JSONArray history, String filterPos) {
        return buildWorldbooksText(agentId, extraIds, userPrompt, history, filterPos, null);
    }

    public synchronized String buildWorldbooksText(
            String agentId, JSONArray extraIds, String userPrompt, JSONArray history, String filterPos, List<String> hitNamesOut) {
        Set<String> extra = new HashSet<String>();
        if (extraIds != null) {
            for (int i = 0; i < extraIds.length(); i++) {
                String s = extraIds.optString(i, "").trim();
                if (s.length() > 0) extra.add(s);
            }
        }
        List<JSONObject> matched = new ArrayList<JSONObject>();
        for (int i = 0; i < worldbooks.size(); i++) {
            JSONObject wb = worldbooks.get(i);
            // enabled is controlled per-role-card in sidebar
            String id = wb.optString("id", "");
            String bound = wb.optString("boundAgentId", "");
            boolean isBound = agentId != null && agentId.length() > 0 && agentId.equals(bound);
            boolean isExtra = extra.contains(id);
            if (!isBound && !isExtra) continue;

            if (filterPos != null && filterPos.length() > 0) {
                String pos = normalizePos(wb.optString("position", "after_char"));
                if (!filterPos.equals(pos)) continue;
            }

            boolean alwaysOn = wb.optBoolean("alwaysOn", true);
            String kwStr = wb.optString("keywords", "").trim();
            boolean hit = alwaysOn || kwStr.length() == 0;
            if (!hit) {
                int depth = Math.max(1, Math.min(wb.optInt("scanDepth", 4), 20));
                String haystack = buildScanHaystack(userPrompt, history, depth);
                hit = matchesAnyKeyword(haystack, kwStr);
                if (hit) {
                    String secKw = wb.optString("secondaryKeywords", "").trim();
                    if (secKw.length() > 0 && !matchesAnyKeyword(haystack, secKw)) {
                        hit = false;
                    }
                }
            }
            if (hit) matched.add(wb);
        }

        Collections.sort(matched, new Comparator<JSONObject>() {
            public int compare(JSONObject a, JSONObject b) {
                return a.optInt("order", 100) - b.optInt("order", 100);
            }
        });

        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < matched.size(); i++) {
            JSONObject wb = matched.get(i);
            String content = wb.optString("content", "").trim();
            if (content.length() == 0) continue;
            String wbTitle = wb.optString("name", "设定");
            if (hitNamesOut != null && !hitNamesOut.contains(wbTitle)) hitNamesOut.add(wbTitle);
            if (sb.length() > 0) sb.append("\n\n");
            sb.append("【世界书：").append(wbTitle).append("】\n").append(content);
        }
        return sb.toString();
    }

    private static String buildScanHaystack(String userPrompt, JSONArray history, int depth) {
        StringBuilder sb = new StringBuilder();
        if (userPrompt != null) sb.append(userPrompt).append('\n');
        if (history != null && history.length() > 0) {
            int start = Math.max(0, history.length() - depth);
            for (int i = start; i < history.length(); i++) {
                JSONObject m = history.optJSONObject(i);
                if (m != null) sb.append(m.optString("content", "")).append('\n');
            }
        }
        return sb.toString().toLowerCase(Locale.US);
    }

    private static boolean matchesAnyKeyword(String haystack, String kwStr) {
        String[] kws = kwStr.split("[,，;；\\n]+");
        for (int k = 0; k < kws.length; k++) {
            String kw = kws[k].trim().toLowerCase(Locale.US);
            if (kw.length() > 0 && haystack.indexOf(kw) >= 0) return true;
        }
        return false;
    }

    public synchronized JSONArray listPromptInserts() {
        JSONArray arr = new JSONArray();
        for (int i = 0; i < promptInserts.size(); i++) arr.put(promptInserts.get(i));
        return arr;
    }

    public synchronized JSONObject createPromptInsert(JSONObject d) {
        if (d == null) return null;
        String name = d.optString("name", "").trim();
        String content = d.optString("content", "").trim();
        if (name.length() == 0 && content.length() == 0) return null;
        if (name.length() == 0) name = "未命名提示词";
        JSONObject pi = new JSONObject();
        try {
            pi.put("id", "pi_" + System.currentTimeMillis() + "_" + (promptInserts.size() + 1));
            pi.put("name", name);
            pi.put("content", content);
            pi.put("updatedAt", System.currentTimeMillis());
        } catch (JSONException ignored) {}
        promptInserts.add(0, pi);
        saveList(piFile, promptInserts);
        return pi;
    }

    public synchronized JSONObject updatePromptInsert(String id, JSONObject d) {
        if (id == null || d == null) return null;
        for (int i = 0; i < promptInserts.size(); i++) {
            JSONObject pi = promptInserts.get(i);
            if (!id.equals(pi.optString("id", ""))) continue;
            try {
                if (d.has("name")) pi.put("name", d.optString("name", pi.optString("name", "")).trim());
                if (d.has("content")) pi.put("content", d.optString("content", "").trim());
                pi.put("updatedAt", System.currentTimeMillis());
            } catch (JSONException ignored) {}
            saveList(piFile, promptInserts);
            return pi;
        }
        return null;
    }

    public synchronized boolean deletePromptInsert(String id) {
        if (id == null) return false;
        for (int i = 0; i < promptInserts.size(); i++) {
            if (id.equals(promptInserts.get(i).optString("id", ""))) {
                promptInserts.remove(i);
                saveList(piFile, promptInserts);
                return true;
            }
        }
        return false;
    }

    public synchronized String buildPromptInsertsText(JSONArray enabledIds) {
        if (enabledIds == null || enabledIds.length() == 0) return "";
        Set<String> set = new HashSet<String>();
        for (int i = 0; i < enabledIds.length(); i++) {
            String s = enabledIds.optString(i, "").trim();
            if (s.length() > 0) set.add(s);
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < promptInserts.size(); i++) {
            JSONObject pi = promptInserts.get(i);
            if (!set.contains(pi.optString("id", ""))) continue;
            String content = pi.optString("content", "").trim();
            if (content.length() == 0) continue;
            if (sb.length() > 0) sb.append("\n\n");
            sb.append("【提示词插入：").append(pi.optString("name", "")).append("】\n").append(content);
        }
        return sb.toString();
    }

    public synchronized void replaceAll(JSONArray wbs, JSONArray pis) {
        if (wbs != null) {
            worldbooks.clear();
            for (int i = 0; i < wbs.length(); i++) {
                JSONObject o = wbs.optJSONObject(i);
                if (o != null) worldbooks.add(o);
            }
            saveList(wbFile, worldbooks);
        }
        if (pis != null) {
            promptInserts.clear();
            for (int i = 0; i < pis.length(); i++) {
                JSONObject o = pis.optJSONObject(i);
                if (o != null) promptInserts.add(o);
            }
            saveList(piFile, promptInserts);
        }
    }

    private void loadList(File f, List<JSONObject> target) {
        target.clear();
        if (!f.exists()) return;
        try {
            FileInputStream fis = new FileInputStream(f);
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) out.write(buf, 0, n);
            fis.close();
            JSONArray arr = new JSONArray(new String(out.toByteArray(), UTF8));
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null) target.add(o);
            }
        } catch (Exception ignored) {}
    }

    private void saveList(File f, List<JSONObject> src) {
        try {
            File parent = f.getParentFile();
            if (parent != null && !parent.exists()) parent.mkdirs();
            JSONArray arr = new JSONArray();
            for (int i = 0; i < src.size(); i++) arr.put(src.get(i));
            File tmp = new File(f.getAbsolutePath() + ".tmp");
            Writer w = new OutputStreamWriter(new FileOutputStream(tmp), UTF8);
            try { w.write(arr.toString()); } finally { w.close(); }
            if (f.exists() && !f.delete()) { /* ignore */ }
            if (!tmp.renameTo(f)) {
                Writer w2 = new OutputStreamWriter(new FileOutputStream(f), UTF8);
                try { w2.write(arr.toString()); } finally { w2.close(); }
                tmp.delete();
            }
        } catch (Exception ignored) {}
    }
}
