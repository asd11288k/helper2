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
 * 角色卡生态资源存储（v1.6.1：酒馆同款「书 -> 多条目」世界书引擎）：
 * - 每本世界书支持多条独立条目（entries），每条独立配置：标题、开关、蓝灯常驻/绿灯关键词、
 *   主词/次级词、插入位置（after_sys / before_char / after_char / at_depth 指定深度）、
 *   插入深度（insertDepth）、扫描深度（scanDepth）、顺序权重（order）、触发概率（probability 0-100%）。
 * - 自动向下兼容旧版单条扁平世界书。
 */
public final class RoleResourceStore {
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private final File wbFile;
    private final File piFile;
    private final List<JSONObject> worldbooks = new ArrayList<JSONObject>();
    private volatile String activeMatchSessionId = "";
    public void setActiveMatchSessionId(String sid) { this.activeMatchSessionId = sid == null ? "" : sid.trim(); }
    private final List<JSONObject> promptInserts = new ArrayList<JSONObject>();

    public RoleResourceStore(File dataDir) {
        this.wbFile = new File(dataDir, "worldbooks.json");
        this.piFile = new File(dataDir, "prompt_inserts.json");
        loadList(wbFile, worldbooks);
        migrateLegacyWorldbooks();
        loadList(piFile, promptInserts);
    }

    private void migrateLegacyWorldbooks() {
        boolean changed = false;
        for (int i = 0; i < worldbooks.size(); i++) {
            JSONObject wb = worldbooks.get(i);
            if (wb != null && normalizeWorldbookInPlace(wb)) changed = true;
        }
        if (changed) saveList(wbFile, worldbooks);
    }

    private static boolean normalizeWorldbookInPlace(JSONObject wb) {
        if (wb == null) return false;
        JSONArray entries = wb.optJSONArray("entries");
        if (entries != null) {
            JSONArray norm = new JSONArray();
            for (int i = 0; i < entries.length(); i++) {
                JSONObject en = entries.optJSONObject(i);
                if (en != null) norm.put(normalizeEntry(en, i + 1));
            }
            try { wb.put("entries", norm); } catch (JSONException ignored) {}
            return false;
        }
        // 旧版单条扁平世界书无缝升级为 1 条 entries
        JSONArray arr = new JSONArray();
        String legacyContent = wb.optString("content", "").trim();
        if (legacyContent.length() > 0) {
            JSONObject en = new JSONObject();
            try {
                en.put("id", "e_" + System.currentTimeMillis() + "_1");
                en.put("title", wb.optString("name", "默认条目"));
                en.put("enabled", wb.optBoolean("enabled", true));
                en.put("alwaysOn", wb.optBoolean("alwaysOn", true));
                en.put("keywords", wb.optString("keywords", "").trim());
                en.put("secondaryKeywords", wb.optString("secondaryKeywords", "").trim());
                en.put("position", normalizePos(wb.optString("position", "after_char")));
                en.put("insertDepth", Math.max(0, Math.min(wb.optInt("insertDepth", 4), 20)));
                en.put("scanDepth", Math.max(1, Math.min(wb.optInt("scanDepth", 4), 20)));
                en.put("order", wb.optInt("order", 100));
                en.put("probability", Math.max(0, Math.min(wb.optInt("probability", 100), 100)));
                en.put("content", legacyContent);
            } catch (JSONException ignored) {}
            arr.put(en);
        }
        try { wb.put("entries", arr); } catch (JSONException ignored) {}
        return true;
    }

    private static JSONObject normalizeEntry(JSONObject d, int seq) {
        JSONObject en = new JSONObject();
        try {
            String eid = d.optString("id", "").trim();
            if (eid.length() == 0) eid = "e_" + System.currentTimeMillis() + "_" + seq;
            en.put("id", eid);
            en.put("title", d.optString("title", "").trim());
            en.put("enabled", d.optBoolean("enabled", true));
            en.put("alwaysOn", d.optBoolean("alwaysOn", true));
            en.put("keywords", d.optString("keywords", "").trim());
            en.put("secondaryKeywords", d.optString("secondaryKeywords", "").trim());
            en.put("position", normalizePos(d.optString("position", "after_char")));
            en.put("insertDepth", Math.max(0, Math.min(d.optInt("insertDepth", 4), 20)));
            en.put("scanDepth", Math.max(1, Math.min(d.optInt("scanDepth", 4), 20)));
            en.put("order", d.optInt("order", 100));
            en.put("probability", Math.max(0, Math.min(d.optInt("probability", 100), 100)));
            en.put("content", d.optString("content", "").trim());
        } catch (JSONException ignored) {}
        return en;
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
        JSONArray rawEntries = d.optJSONArray("entries");
        if (name.length() == 0 && content.length() == 0 && (rawEntries == null || rawEntries.length() == 0)) return null;
        if (name.length() == 0) name = "未命名世界书";
        JSONObject wb = new JSONObject();
        try {
            wb.put("id", "wb_" + System.currentTimeMillis() + "_" + (worldbooks.size() + 1));
            wb.put("name", name);
            wb.put("enabled", d.optBoolean("enabled", true));
            wb.put("boundAgentId", d.optString("boundAgentId", "").trim());
            wb.put("boundSessionId", d.optString("boundSessionId", "").trim());
            wb.put("boundAgentName", d.optString("boundAgentName", "").trim());
            wb.put("source", d.optString("source", "manual").trim());
            JSONArray entries = new JSONArray();
            if (rawEntries != null) {
                for (int i = 0; i < rawEntries.length(); i++) {
                    JSONObject en = rawEntries.optJSONObject(i);
                    if (en != null) entries.put(normalizeEntry(en, i + 1));
                }
            } else if (content.length() > 0) {
                JSONObject first = new JSONObject();
                first.put("title", d.optString("title", name));
                first.put("enabled", d.optBoolean("enabled", true));
                first.put("alwaysOn", d.optBoolean("alwaysOn", true));
                first.put("keywords", d.optString("keywords", "").trim());
                first.put("secondaryKeywords", d.optString("secondaryKeywords", "").trim());
                first.put("position", normalizePos(d.optString("position", "after_char")));
                first.put("insertDepth", Math.max(0, Math.min(d.optInt("insertDepth", 4), 20)));
                first.put("scanDepth", Math.max(1, Math.min(d.optInt("scanDepth", 4), 20)));
                first.put("order", d.optInt("order", 100));
                first.put("probability", Math.max(0, Math.min(d.optInt("probability", 100), 100)));
                first.put("content", content);
                entries.put(normalizeEntry(first, 1));
            }
            wb.put("entries", entries);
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
                if (d.has("enabled")) wb.put("enabled", d.optBoolean("enabled", true));
                if (d.has("boundAgentId")) wb.put("boundAgentId", d.optString("boundAgentId", "").trim());
                if (d.has("boundSessionId")) wb.put("boundSessionId", d.optString("boundSessionId", "").trim());
                if (d.has("boundAgentName")) wb.put("boundAgentName", d.optString("boundAgentName", "").trim());
                if (d.has("source")) wb.put("source", d.optString("source", "manual").trim());
                if (d.has("entries")) {
                    JSONArray raw = d.optJSONArray("entries");
                    JSONArray norm = new JSONArray();
                    if (raw != null) {
                        for (int k = 0; k < raw.length(); k++) {
                            JSONObject en = raw.optJSONObject(k);
                            if (en != null) norm.put(normalizeEntry(en, k + 1));
                        }
                    }
                    wb.put("entries", norm);
                }
                wb.put("updatedAt", System.currentTimeMillis());
            } catch (JSONException ignored) {}
            saveList(wbFile, worldbooks);
            return wb;
        }
        return null;
    }

    public synchronized JSONObject upsertWorldbookEntry(JSONObject d) {
        if (d == null) return null;
        String name = d.optString("name", "").trim();
        if (name.length() == 0) name = "开局世界书";
        String aid = d.optString("boundAgentId", "").trim();
        String sid = d.optString("boundSessionId", "").trim();
        String src = d.optString("source", "tavern").trim();
        JSONObject incomingEntry = d.optJSONObject("entry");
        JSONArray incomingArr = d.optJSONArray("entries");

        JSONObject target = null;
        for (int i = 0; i < worldbooks.size(); i++) {
            JSONObject w = worldbooks.get(i);
            if (w == null) continue;
            if (!name.equals(w.optString("name", "").trim())) continue;
            if (aid.length() > 0 && !aid.equals(w.optString("boundAgentId", "").trim())) continue;
            String wSid = w.optString("boundSessionId", "").trim();
            if (sid.length() > 0 && !sid.equals(wSid)) continue;
            target = w;
            break;
        }
        if (target == null) {
            JSONObject createReq = new JSONObject();
            try {
                createReq.put("name", name).put("source", src).put("boundAgentId", aid)
                         .put("boundSessionId", sid).put("entries", new JSONArray());
            } catch (JSONException ignored) {}
            target = createWorldbook(createReq);
        }
        if (target == null) return null;

        JSONArray cur = target.optJSONArray("entries");
        if (cur == null) cur = new JSONArray();
        List<JSONObject> toAdd = new ArrayList<JSONObject>();
        if (incomingEntry != null) toAdd.add(incomingEntry);
        if (incomingArr != null) {
            for (int i = 0; i < incomingArr.length(); i++) {
                JSONObject o = incomingArr.optJSONObject(i);
                if (o != null) toAdd.add(o);
            }
        }
        for (int a = 0; a < toAdd.size(); a++) {
            JSONObject raw = toAdd.get(a);
            JSONObject norm = normalizeEntry(raw, cur.length() + 1);
            String t = norm.optString("title", "").trim();
            int dup = -1;
            if (t.length() > 0) {
                for (int j = 0; j < cur.length(); j++) {
                    JSONObject ex = cur.optJSONObject(j);
                    if (ex != null && t.equals(ex.optString("title", "").trim())) { dup = j; break; }
                }
            }
            try {
                if (dup >= 0) cur.put(dup, norm);
                else cur.put(norm);
            } catch (JSONException ignored) {}
        }
        try {
            target.put("entries", cur);
            target.put("updatedAt", System.currentTimeMillis());
        } catch (JSONException ignored) {}
        saveList(wbFile, worldbooks);
        return target;
    }

    public synchronized int deleteWorldbooksBySession(String agentId, String sessionId) {
        if (agentId == null || agentId.trim().length() == 0 || sessionId == null || sessionId.trim().length() == 0) return 0;
        int removed = 0;
        for (int i = worldbooks.size() - 1; i >= 0; i--) {
            JSONObject w = worldbooks.get(i);
            if (w != null && agentId.equals(w.optString("boundAgentId", "")) && sessionId.equals(w.optString("boundSessionId", ""))) {
                worldbooks.remove(i);
                removed++;
            }
        }
        if (removed > 0) saveList(wbFile, worldbooks);
        return removed;
    }

    public synchronized int deleteWorldbooksByAgent(String agentId) {
        if (agentId == null || agentId.trim().length() == 0) return 0;
        int removed = 0;
        for (int i = worldbooks.size() - 1; i >= 0; i--) {
            JSONObject w = worldbooks.get(i);
            if (w != null && agentId.equals(w.optString("boundAgentId", ""))) {
                worldbooks.remove(i);
                removed++;
            }
        }
        if (removed > 0) saveList(wbFile, worldbooks);
        return removed;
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
        if (pos == null) return "after_char";
        String p = pos.trim().toLowerCase();
        if ("after_sys".equals(p) || "before_char".equals(p) || "after_char".equals(p) || "at_depth".equals(p)) return p;
        if ("before_character_definition".equals(p) || "before_char_defs".equals(p) || "before".equals(p)) return "before_char";
        if ("after_character_definition".equals(p) || "after_char_defs".equals(p) || "after".equals(p)) return "after_char";
        if ("in_chat".equals(p) || "depth".equals(p)) return "at_depth";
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
        List<JSONObject> matched = collectMatchedEntries(agentId, extraIds, userPrompt, history, filterPos);
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < matched.size(); i++) {
            JSONObject item = matched.get(i);
            String content = item.optString("content", "").trim();
            if (content.length() == 0) continue;
            String hitLabel = item.optString("_hitLabel", "设定");
            if (hitNamesOut != null && !hitNamesOut.contains(hitLabel)) hitNamesOut.add(hitLabel);
            if (sb.length() > 0) sb.append("\n\n");
            sb.append(content);
        }
        return sb.toString();
    }

    /** 收集所有命中的「指定深度（at_depth / @D）」条目，供拼接到对话历史指定倒数深度。 */
    public synchronized List<JSONObject> buildDepthInjections(
            String agentId, JSONArray extraIds, String userPrompt, JSONArray history, List<String> hitNamesOut) {
        List<JSONObject> matched = collectMatchedEntries(agentId, extraIds, userPrompt, history, "at_depth");
        if (hitNamesOut != null) {
            for (int i = 0; i < matched.size(); i++) {
                String lbl = matched.get(i).optString("_hitLabel", "");
                if (lbl.length() > 0 && !hitNamesOut.contains(lbl)) hitNamesOut.add(lbl);
            }
        }
        return matched;
    }

    /** 将命中的 @D 条目按 insertDepth（0 = 紧贴最新末尾）无损插入到历史副本中。 */
    public static JSONArray applyDepthInjections(JSONArray hist, List<JSONObject> depthEntries) {
        if (depthEntries == null || depthEntries.isEmpty()) return hist;
        List<JSONObject> list = new ArrayList<JSONObject>();
        if (hist != null) {
            for (int i = 0; i < hist.length(); i++) {
                JSONObject o = hist.optJSONObject(i);
                if (o != null) list.add(o);
            }
        }
        for (int i = 0; i < depthEntries.size(); i++) {
            JSONObject en = depthEntries.get(i);
            String content = en.optString("content", "").trim();
            if (content.length() == 0) continue;
            int depth = Math.max(0, Math.min(en.optInt("insertDepth", 4), 20));
            int idx = Math.max(0, list.size() - depth);
            try {
                list.add(idx, new JSONObject().put("role", "system").put("content", content));
            } catch (JSONException ignored) {}
        }
        JSONArray out = new JSONArray();
        for (int i = 0; i < list.size(); i++) out.put(list.get(i));
        return out;
    }

    private List<JSONObject> collectMatchedEntries(
            String agentId, JSONArray extraIds, String userPrompt, JSONArray history, String filterPos) {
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
            if (wb == null) continue;
            String id = wb.optString("id", "");
            String bound = wb.optString("boundAgentId", "");
            boolean isBound = agentId != null && agentId.length() > 0 && agentId.equals(bound);
            boolean isExtra = extra.contains(id);
            if (!isBound && !isExtra) continue;
            String boundSid = wb.optString("boundSessionId", "").trim();
            String curSid = activeMatchSessionId;
            if (boundSid.length() > 0 && curSid != null && curSid.length() > 0 && !boundSid.equals(curSid)) continue;
            String wbName = wb.optString("name", "世界书");
            JSONArray entries = wb.optJSONArray("entries");
            if (entries == null || entries.length() == 0) continue;

            for (int j = 0; j < entries.length(); j++) {
                JSONObject en = entries.optJSONObject(j);
                if (en == null || !en.optBoolean("enabled", true)) continue;
                String content = en.optString("content", "").trim();
                if (content.length() == 0) continue;

                String pos = normalizePos(en.optString("position", "after_char"));
                if (filterPos != null && filterPos.length() > 0 && !filterPos.equals(pos)) continue;

                boolean alwaysOn = en.optBoolean("alwaysOn", true);
                String kwStr = en.optString("keywords", "").trim();
                boolean hit = alwaysOn || kwStr.length() == 0;
                if (!hit) {
                    int sDepth = Math.max(1, Math.min(en.optInt("scanDepth", 4), 20));
                    String haystack = buildScanHaystack(userPrompt, history, sDepth);
                    hit = matchesAnyKeyword(haystack, kwStr);
                    if (hit) {
                        String secKw = en.optString("secondaryKeywords", "").trim();
                        if (secKw.length() > 0 && !matchesAnyKeyword(haystack, secKw)) hit = false;
                    }
                }
                if (!hit) continue;

                // 触发概率（0-100%，默认 100%）
                int prob = Math.max(0, Math.min(en.optInt("probability", 100), 100));
                if (prob <= 0) continue;
                if (prob < 100 && (Math.random() * 100.0) >= prob) continue;

                try {
                    JSONObject copy = new JSONObject(en.toString());
                    String title = en.optString("title", "").trim();
                    copy.put("_hitLabel", title.length() > 0 ? (wbName + "·" + title) : wbName);
                    matched.add(copy);
                } catch (JSONException ignored) {}
            }
        }
        Collections.sort(matched, new Comparator<JSONObject>() {
            public int compare(JSONObject a, JSONObject b) {
                return a.optInt("order", 100) - b.optInt("order", 100);
            }
        });
        return matched;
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

    // ========== v1.6.74：酒馆预设（Preset）完整持久化与组装（取代提示词插入） ==========
    private File presetFile() {
        return new File(piFile.getParentFile(), "presets.json");
    }

    private List<JSONObject> loadPresetsInternal() {
        File pf = presetFile();
        List<JSONObject> list = new ArrayList<JSONObject>();
        if (pf.exists()) {
            loadList(pf, list);
            return list;
        }
        // 自动平滑迁移旧 prompt_inserts.json 数据为预设，零数据丢失
        for (int i = 0; i < promptInserts.size(); i++) {
            JSONObject oldPi = promptInserts.get(i);
            if (oldPi == null) continue;
            try {
                JSONObject ps = new JSONObject();
                ps.put("id", oldPi.optString("id", "ps_mig_" + i));
                ps.put("name", oldPi.optString("name", "未命名预设"));
                ps.put("source", "custom");
                ps.put("temperature", 1.0);
                ps.put("topP", 1.0);
                ps.put("maxTokens", 0);
                JSONArray prompts = new JSONArray();
                String c = oldPi.optString("content", "").trim();
                if (c.length() > 0) {
                    prompts.put(new JSONObject()
                            .put("id", "m1")
                            .put("name", "主提示词")
                            .put("role", "system")
                            .put("enabled", true)
                            .put("position", "main")
                            .put("depth", 4)
                            .put("content", c));
                }
                ps.put("prompts", prompts);
                ps.put("updatedAt", oldPi.optLong("updatedAt", System.currentTimeMillis()));
                list.add(ps);
            } catch (JSONException ignored) {}
        }
        if (!list.isEmpty()) saveList(pf, list);
        return list;
    }

    public synchronized JSONArray listPresets() {
        List<JSONObject> list = loadPresetsInternal();
        JSONArray arr = new JSONArray();
        for (int i = 0; i < list.size(); i++) arr.put(list.get(i));
        return arr;
    }

    public synchronized JSONObject findPreset(String id) {
        if (id == null || id.trim().length() == 0) return null;
        List<JSONObject> list = loadPresetsInternal();
        for (int i = 0; i < list.size(); i++) {
            JSONObject o = list.get(i);
            if (id.equals(o.optString("id", ""))) return o;
        }
        return null;
    }

    public synchronized JSONObject createPreset(JSONObject d) {
        if (d == null) return null;
        String name = d.optString("name", "").trim();
        if (name.length() == 0) name = "未命名预设";
        List<JSONObject> list = loadPresetsInternal();
        JSONObject ps = new JSONObject();
        try {
            ps.put("id", "ps_" + System.currentTimeMillis() + "_" + (list.size() + 1));
            ps.put("name", name);
            ps.put("source", d.optString("source", "custom"));
            ps.put("temperature", d.optDouble("temperature", 1.0));
            ps.put("topP", d.optDouble("topP", 1.0));
            ps.put("maxTokens", d.optInt("maxTokens", 0));
            JSONArray prompts = d.optJSONArray("prompts");
            ps.put("prompts", prompts != null ? prompts : new JSONArray());
            JSONArray rxs = d.optJSONArray("regexScripts");
            ps.put("regexScripts", rxs != null ? rxs : new JSONArray());
            JSONArray hsc = d.optJSONArray("helperScripts");
            ps.put("helperScripts", hsc != null ? hsc : new JSONArray());
            JSONObject hvs = d.optJSONObject("helperVars");
            ps.put("helperVars", hvs != null ? hvs : new JSONObject());
            ps.put("updatedAt", System.currentTimeMillis());
        } catch (JSONException ignored) {}
        list.add(0, ps);
        saveList(presetFile(), list);
        return ps;
    }

    public synchronized JSONObject updatePreset(String id, JSONObject d) {
        if (id == null || d == null) return null;
        List<JSONObject> list = loadPresetsInternal();
        for (int i = 0; i < list.size(); i++) {
            JSONObject ps = list.get(i);
            if (!id.equals(ps.optString("id", ""))) continue;
            try {
                if (d.has("name")) ps.put("name", d.optString("name", ps.optString("name", "")).trim());
                if (d.has("source")) ps.put("source", d.optString("source", ps.optString("source", "custom")));
                if (d.has("temperature")) ps.put("temperature", d.optDouble("temperature", 1.0));
                if (d.has("topP")) ps.put("topP", d.optDouble("topP", 1.0));
                if (d.has("maxTokens")) ps.put("maxTokens", d.optInt("maxTokens", 0));
                if (d.has("prompts") && d.optJSONArray("prompts") != null) ps.put("prompts", d.optJSONArray("prompts"));
                if (d.has("regexScripts") && d.optJSONArray("regexScripts") != null) ps.put("regexScripts", d.optJSONArray("regexScripts"));
                if (d.has("helperScripts") && d.optJSONArray("helperScripts") != null) ps.put("helperScripts", d.optJSONArray("helperScripts"));
                if (d.has("helperVars") && d.optJSONObject("helperVars") != null) ps.put("helperVars", d.optJSONObject("helperVars"));
                ps.put("updatedAt", System.currentTimeMillis());
            } catch (JSONException ignored) {}
            saveList(presetFile(), list);
            return ps;
        }
        return null;
    }

    public synchronized boolean deletePreset(String id) {
        if (id == null) return false;
        List<JSONObject> list = loadPresetsInternal();
        for (int i = 0; i < list.size(); i++) {
            if (id.equals(list.get(i).optString("id", ""))) {
                list.remove(i);
                saveList(presetFile(), list);
                return true;
            }
        }
        return false;
    }

    public synchronized void replacePresets(JSONArray arr) {
        List<JSONObject> list = new ArrayList<JSONObject>();
        if (arr != null) {
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null) list.add(o);
            }
        }
        saveList(presetFile(), list);
    }

    public synchronized String buildPresetMainText(String presetId) {
        JSONObject ps = findPreset(presetId);
        if (ps == null) return "";
        JSONArray prompts = ps.optJSONArray("prompts");
        if (prompts == null || prompts.length() == 0) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < prompts.length(); i++) {
            JSONObject m = prompts.optJSONObject(i);
            if (m == null || !m.optBoolean("enabled", true)) continue;
            String pos = m.optString("position", "main");
            if ("depth".equals(pos)) continue;
            String content = m.optString("content", "").trim();
            if (content.length() == 0) continue;
            if (sb.length() > 0) sb.append("\n\n");
            sb.append(content);
        }
        return sb.toString();
    }

    public synchronized List<JSONObject> buildPresetDepthInjections(String presetId) {
        List<JSONObject> out = new ArrayList<JSONObject>();
        JSONObject ps = findPreset(presetId);
        if (ps == null) return out;
        JSONArray prompts = ps.optJSONArray("prompts");
        if (prompts == null) return out;
        for (int i = 0; i < prompts.length(); i++) {
            JSONObject m = prompts.optJSONObject(i);
            if (m == null || !m.optBoolean("enabled", true)) continue;
            if (!"depth".equals(m.optString("position", "main"))) continue;
            String content = m.optString("content", "").trim();
            if (content.length() == 0) continue;
            try {
                out.add(new JSONObject()
                        .put("depth", Math.max(0, m.optInt("depth", 4)))
                        .put("order", 1000 + i)
                        .put("role", m.optString("role", "system"))
                        .put("content", content));
            } catch (JSONException ignored) {}
        }
        return out;
    }

    /** v1.6.76：轻量酒馆宏 + 提示词模板（EJS 条件/变量）预处理器。 */
    public static String renderPromptTemplate(String raw, String charName, String userName, JSONObject vars) {
        if (raw == null || raw.length() == 0) return "";
        String out = raw;
        String cn = (charName == null || charName.length() == 0) ? "小助手" : charName;
        String un = (userName == null || userName.length() == 0) ? "用户" : userName;
        out = out.replace("{{trim}}", "").replace("<|sep|>", "\n").replace("<|merge|>", "");
        out = out.replace("{{char}}", cn).replace("{{CHAR}}", cn).replace("{{user}}", un).replace("{{USER}}", un);
        if (vars != null) {
            // {{getvar::key}}
            java.util.regex.Matcher m1 = java.util.regex.Pattern.compile("\\{\\{getvar::([^}]+)\\}\\}").matcher(out);
            StringBuffer sb1 = new StringBuffer();
            while (m1.find()) {
                String k = m1.group(1).trim();
                Object val = vars.opt(k);
                m1.appendReplacement(sb1, java.util.regex.Matcher.quoteReplacement(val == null ? "" : String.valueOf(val)));
            }
            m1.appendTail(sb1);
            out = sb1.toString();

            // <%= getvar('key') %>
            java.util.regex.Matcher m2 = java.util.regex.Pattern.compile("<%=\\s*getvar\\(['\"]([^'\"]+)['\"]\\)\\s*%>").matcher(out);
            StringBuffer sb2 = new StringBuffer();
            while (m2.find()) {
                String k = m2.group(1).trim();
                Object val = vars.opt(k);
                m2.appendReplacement(sb2, java.util.regex.Matcher.quoteReplacement(val == null ? "" : String.valueOf(val)));
            }
            m2.appendTail(sb2);
            out = sb2.toString();

            // <% if (getvar('key') OP val) { %>A<% } else { %>B<% } %> / <% if (getvar('key')) { %>A<% } %>
            java.util.regex.Matcher m3 = java.util.regex.Pattern.compile(
                    "<%\\s*if\\s*\\(\\s*getvar\\(['\"]([^'\"]+)['\"]\\)\\s*(?:(>=|<=|==|!=|>|<)\\s*([^)]+))?\\)\\s*\\{\\s*%>([\\s\\S]*?)(?:<%\\s*\\}\\s*else\\s*\\{\\s*%>([\\s\\S]*?))?<%\\s*\\}\\s*%>")
                    .matcher(out);
            StringBuffer sb3 = new StringBuffer();
            while (m3.find()) {
                String k = m3.group(1).trim();
                String op = m3.group(2);
                String rhsRaw = m3.group(3);
                String thenPart = m3.group(4) == null ? "" : m3.group(4);
                String elsePart = m3.group(5) == null ? "" : m3.group(5);
                boolean cond = evalSimpleCond(vars.opt(k), op, rhsRaw);
                m3.appendReplacement(sb3, java.util.regex.Matcher.quoteReplacement(cond ? thenPart : elsePart));
            }
            m3.appendTail(sb3);
            out = sb3.toString();
        }
        return out.trim();
    }

    private static boolean evalSimpleCond(Object lhs, String op, String rhsRaw) {
        if (op == null || rhsRaw == null) {
            if (lhs == null) return false;
            if (lhs instanceof Boolean) return ((Boolean) lhs).booleanValue();
            if (lhs instanceof Number) return ((Number) lhs).doubleValue() != 0.0;
            String ls = String.valueOf(lhs).trim();
            return ls.length() > 0 && !"false".equalsIgnoreCase(ls) && !"0".equals(ls);
        }
        String rhs = rhsRaw.trim();
        if ((rhs.startsWith("'") && rhs.endsWith("'")) || (rhs.startsWith("\"") && rhs.endsWith("\""))) {
            rhs = rhs.substring(1, rhs.length() - 1);
        }
        String ls = lhs == null ? "" : String.valueOf(lhs).trim();
        try {
            double a = Double.parseDouble(ls);
            double b = Double.parseDouble(rhs);
            if (">=".equals(op)) return a >= b;
            if ("<=".equals(op)) return a <= b;
            if (">".equals(op)) return a > b;
            if ("<".equals(op)) return a < b;
            if ("==".equals(op)) return Math.abs(a - b) < 1e-9;
            if ("!=".equals(op)) return Math.abs(a - b) >= 1e-9;
        } catch (NumberFormatException ignored) {}
        if ("==".equals(op)) return ls.equals(rhs);
        if ("!=".equals(op)) return !ls.equals(rhs);
        return false;
    }
}
