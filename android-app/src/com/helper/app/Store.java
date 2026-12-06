package com.helper.app;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.Charset;
import java.io.RandomAccessFile;

/**
 * 智能体持久化：与网页版 agents.json 结构完全一致 {"agents":[{id,name,setting,messages}]}。
 * 纯 JVM 类，不依赖 Android SDK；写入采用 tmp + rename 原子替换（对齐 Python 版 os.replace）。
 */
public final class Store {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    private final File file;
    private JSONArray agents;

    public Store(File file) {
        this.file = file;
        this.agents = load();
        hydrateAvatars();
        migrateSessions();
        // 首次启动（或损坏文件降级为空）时内置默认智能体
        if (agents.length() == 0) {
            try {
                JSONObject a = new JSONObject()
                        .put("id", "default")
                        .put("name", "小助手")
                        .put("setting", "你是用户的小助手，对话风格简单高效，皆是为了完成用户的任务。")
                        .put("sessions", new JSONArray().put(
                                new JSONObject().put("id", "s1").put("name", "会话 1")
                                        .put("messages", new JSONArray())))
                        .put("activeSessionId", "s1")
                        .put("messages", new JSONArray());
                agents.put(a);
                save();
            } catch (JSONException ignored) {}
        }
    }

    public File file() { return file; }

    /** v1.3.4 补丁：完整还原备份中的全部角色卡与会话聊天记录。 */
    public synchronized int replaceAgents(JSONArray newAgents) {
        if (newAgents == null || newAgents.length() == 0) return 0;
        JSONArray clean = new JSONArray();
        for (int i = 0; i < newAgents.length(); i++) {
            JSONObject o = newAgents.optJSONObject(i);
            if (o != null && o.optString("id", "").trim().length() > 0) clean.put(o);
        }
        if (clean.length() == 0) return 0;
        this.agents = clean;
        migrateSessions();
        save();
        return clean.length();
    }

    public JSONArray agents() { return agents; }

    private JSONArray load() {
        try {
            if (!file.exists()) return new JSONArray();
            byte[] b = readAll(file);
            if (b.length == 0) return new JSONArray();
            JSONObject root = new JSONObject(new String(b, UTF8));
            JSONArray a = root.optJSONArray("agents");
            return a != null ? a : new JSONArray();
        } catch (Exception e) {
            return new JSONArray(); // 损坏文件按空处理，与 Python 版一致
        }
    }

    public JSONObject find(String id) {
        for (int i = 0; i < agents.length(); i++) {
            JSONObject a = agents.optJSONObject(i);
            if (a != null && id.equals(a.optString("id", ""))) return a;
        }
        return null;
    }

    /** 老版 agents.json 只有 messages：升级为单会话结构，历史一条不丢。 */
    private void migrateSessions() {
        boolean changed = false;
        for (int i = 0; i < agents.length(); i++) {
            JSONObject a = agents.optJSONObject(i);
            if (a == null) continue;
            JSONArray ss = a.optJSONArray("sessions");
            if (ss != null && ss.length() > 0) {
                if (a.optString("activeSessionId", "").length() == 0) {
                    String first = ss.optJSONObject(0).optString("id", "s1");
                    try { a.put("activeSessionId", first); changed = true; }
                    catch (JSONException ignored) {}
                }
                continue;
            }
            JSONArray old = a.optJSONArray("messages");
            if (old == null) old = new JSONArray();
            try {
                JSONObject s1 = new JSONObject().put("id", "s1").put("name", "会话 1").put("messages", old);
                a.put("sessions", new JSONArray().put(s1));
                a.put("activeSessionId", "s1");
                changed = true;
            } catch (JSONException ignored) {}
        }
        if (changed) save();
    }

    public JSONObject create(String name, String setting) throws JSONException {
        JSONObject a = new JSONObject()
                .put("id", String.valueOf(System.currentTimeMillis()))
                .put("name", name)
                .put("setting", setting)
                .put("sessions", new JSONArray().put(
                        new JSONObject().put("id", "s1").put("name", "会话 1")
                                .put("messages", new JSONArray())))
                .put("activeSessionId", "s1")
                .put("messages", new JSONArray());
        agents.put(a);
        save();
        return a;
    }

    public boolean setFirstMes(String id, String firstMes) {
        JSONObject a = find(id);
        if (a == null) return false;
        try {
            a.put("firstMes", firstMes == null ? "" : firstMes.trim());
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    public boolean setAvatar(String id, String avatarDataUrl) {
        JSONObject a = find(id);
        if (a == null) return false;
        try {
            if (avatarDataUrl != null && avatarDataUrl.length() > 0) a.put("avatar", avatarDataUrl);
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    public JSONObject update(String id, String name, String setting) throws JSONException {
        JSONObject a = find(id);
        if (a == null) return null;
        a.put("name", name).put("setting", setting);
        save();
        return a;
    }

    /** v1.1.21 #2：判断是否已存在同名智能体（excludeId 用于编辑时排除自身；可空）。 */
    public boolean nameExists(String name, String excludeId) {
        if (name == null) return false;
        String n = name.trim();
        if (n.length() == 0) return false;
        for (int i = 0; i < agents.length(); i++) {
            JSONObject a = agents.optJSONObject(i);
            if (a == null) continue;
            if (excludeId != null && excludeId.equals(a.optString("id", ""))) continue;
            if (n.equals(a.optString("name", ""))) return true;
        }
        return false;
    }

    public void delete(String id) {
        JSONArray next = new JSONArray();
        for (int i = 0; i < agents.length(); i++) {
            JSONObject a = agents.optJSONObject(i);
            if (a != null && !id.equals(a.optString("id", ""))) next.put(a);
        }
        agents = next;
        save();
    }

    // ---------- 多会话（需求⑦） ----------
    /** 取智能体的会话数组；不存在则自动补一个。 */
    public JSONArray sessions(String agentId) {
        JSONObject a = find(agentId);
        if (a == null) return null;
        JSONArray ss = a.optJSONArray("sessions");
        if (ss == null) {
            ss = new JSONArray();
            try {
                JSONObject s1 = new JSONObject().put("id", "s1").put("name", "会话 1")
                        .put("messages", a.optJSONArray("messages") == null
                                ? new JSONArray() : a.optJSONArray("messages"));
                ss.put(s1);
                a.put("sessions", ss).put("activeSessionId", "s1");
                save();
            } catch (JSONException ignored) {}
        }
        return ss;
    }

    public JSONObject findSession(String agentId, String sessionId) {
        JSONArray ss = sessions(agentId);
        if (ss == null) return null;
        String sid = sessionId == null || sessionId.length() == 0
                ? find(agentId).optString("activeSessionId", "s1") : sessionId;
        for (int i = 0; i < ss.length(); i++) {
            JSONObject o = ss.optJSONObject(i);
            if (o != null && sid.equals(o.optString("id", ""))) return o;
        }
        return ss.length() > 0 ? ss.optJSONObject(0) : null;
    }

    public JSONObject createSession(String agentId, String name) throws JSONException {
        JSONObject a = find(agentId);
        if (a == null) return null;
        JSONArray ss = sessions(agentId);
        // 需求⑧：id 用「毫秒 + 自增序号」，同一毫秒连开也不重复；名字取已用最大序号 +1
        // 注意：不能用 findSession 判重——它找不到时会回退到 sessions[0]，会死循环
        String id;
        int seq = 0;
        boolean dup;
        do {
            id = "s" + System.currentTimeMillis() + "_" + (seq++);
            dup = false;
            for (int i = 0; i < ss.length(); i++) {
                JSONObject o = ss.optJSONObject(i);
                if (o != null && id.equals(o.optString("id", ""))) { dup = true; break; }
            }
        } while (dup);
        int maxNo = 0;
        for (int i = 0; i < ss.length(); i++) {
            String n = ss.optJSONObject(i) == null ? "" : ss.optJSONObject(i).optString("name", "");
            try {
                int no = Integer.parseInt(n.replaceAll("[^0-9]", ""));
                if (no > maxNo) maxNo = no;
            } catch (Exception ignored) {}
            if (n.startsWith("会话 ")) {
                try {
                    int no = Integer.parseInt(n.substring(3).trim());
                    if (no > maxNo) maxNo = no;
                } catch (Exception ignored) {}
            }
        }
        String finalName = name == null || name.trim().length() == 0
                ? "会话 " + (maxNo + 1) : name.trim();
        JSONArray initMsgs = new JSONArray();
        String fm = a.optString("firstMes", "").trim();
        if (fm.length() > 0) {
            initMsgs.put(new JSONObject().put("role", "assistant").put("content", fm));
        }
        JSONObject s1 = new JSONObject().put("id", id)
                .put("name", finalName)
                .put("messages", initMsgs);
        ss.put(s1);
        a.put("activeSessionId", id);
        save();
        return s1;
    }

    /** 需求⑬：删除指定会话里的单条历史消息；删后不再注入上游上下文。 */
    /** 增量追加一条消息到指定会话（调用方持有 store 锁；并发请求不会互相覆盖）。 */
    public boolean appendMessage(String agentId, String sessionId, String role, String content) {
        return appendMessage(agentId, sessionId, role, content, 0);
    }

    /** v1.1.18 #3：可选把本轮耗时 elapsedMs 一并持久化进消息对象，
     *  切换会话后历史仍能重建「回复耗时」标注（0 表示不记录）。 */
    public boolean appendMessage(String agentId, String sessionId, String role, String content, long elapsedMs) {
        return appendMessage(agentId, sessionId, role, content, elapsedMs, null);
    }

    public boolean appendMessage(String agentId, String sessionId, String role, String content, long elapsedMs, JSONArray toolCalls) {
        return appendMessage(agentId, sessionId, role, content, elapsedMs, toolCalls, 0, 0, 0);
    }

    public boolean appendMessage(String agentId, String sessionId, String role, String content, long elapsedMs, JSONArray toolCalls, int promptTokens, int completionTokens, int totalTokens) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return false;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null) ms = new JSONArray();
        try {
            JSONObject m = new JSONObject().put("role", role).put("content", content);
            if (elapsedMs > 0) m.put("elapsedMs", elapsedMs);
            if (toolCalls != null && toolCalls.length() > 0) m.put("toolCalls", toolCalls);
            if (promptTokens > 0) m.put("promptTokens", promptTokens);
            if (completionTokens > 0) m.put("completionTokens", completionTokens);
            if (totalTokens > 0) m.put("totalTokens", totalTokens);
            ms.put(m);
            s1.put("messages", ms);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", ms);
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    /** v1.3.4：取消生成时仅把干净半成品存入 content，中断说明存元数据，切回会话绝不露出后台系统提示。 */
    public boolean appendInterruptedMessage(String agentId, String sessionId, String partialContent, String note) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return false;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null) ms = new JSONArray();
        try {
            JSONObject m = new JSONObject()
                    .put("role", "assistant")
                    .put("content", partialContent == null ? "" : partialContent)
                    .put("interrupted", true)
                    .put("interruptNote", note == null ? "用户取消了本轮生成" : note);
            ms.put(m);
            s1.put("messages", ms);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", ms);
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    /** v1.3.2：保存每张角色卡独立的快捷开关配置（用户设定/记忆库默认关闭，世界书/提示词插入多选）。 */
    public JSONObject updateCardConfig(String agentId, JSONObject cfg) {
        JSONObject a = find(agentId);
        if (a == null || cfg == null) return null;
        try {
            JSONObject cur = a.optJSONObject("cardConfig");
            if (cur == null) cur = new JSONObject();
            if (cfg.has("useUserProfile")) cur.put("useUserProfile", cfg.optBoolean("useUserProfile", false));
            if (cfg.has("useMemory")) cur.put("useMemory", cfg.optBoolean("useMemory", false));
            if (cfg.has("presetId")) cur.put("presetId", cfg.optString("presetId", ""));
            if (cfg.has("promptInsertIds") && cfg.optJSONArray("promptInsertIds") != null)
                cur.put("promptInsertIds", cfg.optJSONArray("promptInsertIds"));
            if (cfg.has("worldbookIds") && cfg.optJSONArray("worldbookIds") != null)
                cur.put("worldbookIds", cfg.optJSONArray("worldbookIds"));
            if (cfg.has("boundWorldbookId")) cur.put("boundWorldbookId", cfg.optString("boundWorldbookId", ""));
            if (cfg.has("regexScripts") && cfg.optJSONArray("regexScripts") != null) cur.put("regexScripts", cfg.optJSONArray("regexScripts"));
            if (cfg.has("isTavern")) cur.put("isTavern", cfg.optBoolean("isTavern", false));
            if (cfg.has("helperScripts") && cfg.optJSONArray("helperScripts") != null) cur.put("helperScripts", cfg.optJSONArray("helperScripts"));
            if (cfg.has("initialVars") && cfg.optJSONObject("initialVars") != null) cur.put("initialVars", cfg.optJSONObject("initialVars"));
            if (cfg.has("alternateGreetings") && cfg.optJSONArray("alternateGreetings") != null) cur.put("alternateGreetings", cfg.optJSONArray("alternateGreetings"));
            a.put("cardConfig", cur);
            save();
            return cur;
        } catch (JSONException e) { return null; }
    }

    /** v1.6.76：读取/写入会话级角色卡前端变量（供酒馆助手 TavernHelper 与提示词模板 EJS 共用）。 */
    public JSONObject getSessionVars(String agentId, String sessionId) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return new JSONObject();
        JSONObject v = s1.optJSONObject("vars");
        return v != null ? v : new JSONObject();
    }

    public JSONObject setSessionVars(String agentId, String sessionId, JSONObject incoming, boolean replaceAll) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return new JSONObject();
        try {
            JSONObject cur = replaceAll ? new JSONObject() : s1.optJSONObject("vars");
            if (cur == null) cur = new JSONObject();
            if (incoming != null) {
                java.util.Iterator<String> it = incoming.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    cur.put(k, incoming.opt(k));
                }
            }
            s1.put("vars", cur);
            save();
            return cur;
        } catch (JSONException e) { return new JSONObject(); }
    }

    /** 长按编辑：直接改持久化上下文里的这条消息。 */
    public boolean updateMessage(String agentId, String sessionId, int index, String content) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return false;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null || index < 0 || index >= ms.length()) return false;
        JSONObject m = ms.optJSONObject(index);
        if (m == null) return false;
        try {
            m.put("content", content == null ? "" : content);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", ms);
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    /** v1.3.1：更新指定下标消息并删除其后的所有历史消息（用于重新生成并回退分支）。 */
    public boolean replaceAndTruncateAfter(String agentId, String sessionId, int index, String content) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return false;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null || index < 0 || index >= ms.length()) return false;
        try {
            JSONArray next = new JSONArray();
            for (int i = 0; i <= index; i++) {
                JSONObject item = ms.optJSONObject(i);
                if (item == null) continue;
                if (i == index) {
                    item.put("content", content == null ? "" : content);
                }
                next.put(item);
            }
            s1.put("messages", next);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", next);
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    /** v1.3.3：删除 fromIndex 及之后的所有消息（用于用户或 AI 消息重新生成前的干净回退）。 */
    public boolean truncateFrom(String agentId, String sessionId, int fromIndex) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return false;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null || fromIndex < 0 || fromIndex > ms.length()) return false;
        try {
            JSONArray next = new JSONArray();
            for (int i = 0; i < fromIndex; i++) {
                Object item = ms.opt(i);
                if (item != null) next.put(item);
            }
            s1.put("messages", next);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", next);
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    /** v1.3.8：批量删除多条指定下标的消息（用于多选删除模式）。 */
    public synchronized int deleteMessages(String agentId, String sessionId, JSONArray indices) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null || indices == null || indices.length() == 0) return 0;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null || ms.length() == 0) return 0;
        java.util.HashSet<Integer> rm = new java.util.HashSet<Integer>();
        for (int i = 0; i < indices.length(); i++) {
            int idx = indices.optInt(i, -1);
            if (idx >= 0 && idx < ms.length()) rm.add(idx);
        }
        if (rm.isEmpty()) return 0;
        try {
            JSONArray next = new JSONArray();
            for (int i = 0; i < ms.length(); i++) {
                if (!rm.contains(i)) next.put(ms.opt(i));
            }
            s1.put("messages", next);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", next);
            save();
            return rm.size();
        } catch (JSONException e) { return 0; }
    }

    /** v1.3.9：将前 compressCount 条消息替换为一条可视化压缩摘要节点，并保留 compressedOriginals 供折叠查看原文。 */
    /** v1.4.1：按指定 ID 顺序持久化重排左侧边栏角色卡列表。 */
    public synchronized boolean reorderAgents(JSONArray idOrder) {
        if (idOrder == null || idOrder.length() == 0) return false;
        java.util.LinkedHashMap<String, JSONObject> map = new java.util.LinkedHashMap<String, JSONObject>();
        for (int i = 0; i < agents.length(); i++) {
            JSONObject a = agents.optJSONObject(i);
            if (a != null) map.put(a.optString("id", ""), a);
        }
        JSONArray next = new JSONArray();
        for (int i = 0; i < idOrder.length(); i++) {
            String aid = idOrder.optString(i, "");
            JSONObject a = map.remove(aid);
            if (a != null) next.put(a);
        }
        for (JSONObject rest : map.values()) next.put(rest);
        agents = next;
        save();
        return true;
    }

    public synchronized boolean applyCompression(String agentId, String sessionId, int compressCount, String summaryText) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return false;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null || compressCount <= 0 || compressCount > ms.length()) return false;
        try {
            JSONArray originals = new JSONArray();
            int origTotal = 0;
            for (int i = 0; i < compressCount; i++) {
                JSONObject om = ms.optJSONObject(i);
                if (om == null) continue;
                JSONArray prevOrig = om.optJSONArray("compressedOriginals");
                if (om.optBoolean("compressed", false) && prevOrig != null && prevOrig.length() > 0) {
                    for (int j = 0; j < prevOrig.length(); j++) {
                        JSONObject pm = prevOrig.optJSONObject(j);
                        if (pm != null) { originals.put(pm); origTotal++; }
                    }
                } else {
                    String oc = om.optString("content", "");
                    originals.put(new JSONObject()
                            .put("role", om.optString("role", "user"))
                            .put("content", oc));
                    origTotal++;
                }
            }
            int displayCount = origTotal > 0 ? origTotal : compressCount;
            JSONArray next = new JSONArray();
            JSONObject node = new JSONObject()
                    .put("role", "assistant")
                    .put("content", "【上下文已压缩（浓缩了 " + displayCount + " 条早期消息）】\n" + (summaryText == null ? "" : summaryText.trim()))
                    .put("compressed", true)
                    .put("compressedCount", displayCount)
                    .put("compressedOriginals", originals);
            next.put(node);
            for (int i = compressCount; i < ms.length(); i++) {
                next.put(ms.opt(i));
            }
            s1.put("messages", next);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", next);
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    public boolean deleteMessage(String agentId, String sessionId, int index) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null) return false;
        JSONArray ms = s1.optJSONArray("messages");
        if (ms == null || index < 0 || index >= ms.length()) return false;
        // JSONArray.remove(int) 在 org.json 老版本可能不存在，手工重建保序
        JSONArray next = new JSONArray();
        for (int i = 0; i < ms.length(); i++) {
            if (i != index) next.put(ms.opt(i));
        }
        try {
            s1.put("messages", next);
            JSONObject a = find(agentId);
            if (a != null) a.put("messages", next);  // 旧顶层镜像同步，避免下次聊天又带回来
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    public boolean selectSession(String agentId, String sessionId) {
        JSONObject a = find(agentId);
        if (a == null || findSession(agentId, sessionId) == null) return false;
        try { a.put("activeSessionId", sessionId); save(); return true; }
        catch (JSONException e) { return false; }
    }

    public boolean renameSession(String agentId, String sessionId, String name) {
        JSONObject s1 = findSession(agentId, sessionId);
        if (s1 == null || name == null || name.trim().length() == 0) return false;
        try { s1.put("name", name.trim()); save(); return true; }
        catch (JSONException e) { return false; }
    }

    /** 删除会话：至少保留一个，最后一个只清空消息。 */
    public boolean deleteSession(String agentId, String sessionId) {
        JSONObject a = find(agentId);
        JSONArray ss = sessions(agentId);
        if (a == null || ss == null) return false;
        if (ss.length() <= 1) {
            JSONObject only = ss.optJSONObject(0);
            try { only.put("messages", new JSONArray()); save(); return true; }
            catch (JSONException e) { return false; }
        }
        JSONArray next = new JSONArray();
        for (int i = 0; i < ss.length(); i++) {
            JSONObject o = ss.optJSONObject(i);
            if (o != null && !sessionId.equals(o.optString("id", ""))) next.put(o);
        }
        try {
            a.put("sessions", next);
            if (next.length() == 0) {
                JSONObject fallback = new JSONObject().put("id", "s1").put("name", "会话 1").put("messages", new JSONArray());
                next.put(fallback);
            }
            if (sessionId.equals(a.optString("activeSessionId", "")))
                a.put("activeSessionId", next.optJSONObject(0).optString("id", "s1"));
            save();
            return true;
        } catch (JSONException e) { return false; }
    }

    /** 清空某智能体的全部对话（保留名称与设定，兼容旧 /clear 契约）。 */
    public boolean clearMessages(String id) {
        return clearMessages(id, "");
    }

    /** 需求⑦：只清指定会话；sessionId 为空时清当前激活会话。 */
    public boolean clearMessages(String id, String sessionId) {
        JSONObject a = find(id);
        if (a == null) return false;
        try {
            a.put("messages", new JSONArray());
            JSONObject s1 = findSession(id, sessionId);
            if (s1 != null) s1.put("messages", new JSONArray());
            save();
            return true;
        } catch (JSONException e) {
            return false;
        }
    }

    /** 落盘。调用方在修改 messages 后需显式调用（对齐网页版每次聊天后写回）。 */
    private File avatarDir() {
        File parent = file.getParentFile();
        return new File(parent != null ? parent : new File("."), "avatars");
    }

    private void hydrateAvatars() {
        if (agents == null) return;
        File dir = avatarDir();
        for (int i = 0; i < agents.length(); i++) {
            JSONObject a = agents.optJSONObject(i);
            if (a == null) continue;
            String av = a.optString("avatar", "");
            String af = a.optString("avatarFile", "");
            if (av.length() == 0 && af.length() > 0) {
                File f = new File(dir, af);
                if (f.exists() && f.isFile()) {
                    try { a.put("avatar", new String(readAll(f), UTF8)); } catch (Exception ignored) {}
                }
            }
        }
    }

    private JSONArray buildSlimAgentsForDisk() {
        JSONArray out = new JSONArray();
        File dir = avatarDir();
        for (int i = 0; i < agents.length(); i++) {
            JSONObject a = agents.optJSONObject(i);
            if (a == null) continue;
            try {
                JSONObject copy = new JSONObject(a.toString());
                String aid = copy.optString("id", "a" + i).replaceAll("[^A-Za-z0-9_-]", "_");
                String av = copy.optString("avatar", "");
                if (av.startsWith("data:image/") && av.length() > 256) {
                    if (!dir.exists()) dir.mkdirs();
                    String fname = aid + ".img";
                    File f = new File(dir, fname);
                    if (!f.exists() || f.length() != av.getBytes(UTF8).length) {
                        Writer aw = new OutputStreamWriter(new FileOutputStream(f), UTF8);
                        aw.write(av);
                        aw.close();
                    }
                    copy.remove("avatar");
                    copy.put("avatarFile", fname);
                }
                out.put(copy);
            } catch (Exception e) {
                out.put(a);
            }
        }
        return out;
    }

    public void save() {
        try {
            File parent = file.getParentFile();
            if (parent != null) parent.mkdirs();
            File tmp = new File(file.getAbsolutePath() + ".tmp");
            String text = new JSONObject().put("agents", buildSlimAgentsForDisk()).toString();
            Writer w = new OutputStreamWriter(new FileOutputStream(tmp), UTF8);
            w.write(text);
            w.close();
            if (file.exists() && !file.delete()) { /* 忽略，下面 rename 仍覆盖 */ }
            if (!tmp.renameTo(file)) {
                // renameTo 在某些文件系统失败时退化为直接写目标
                Writer w2 = new OutputStreamWriter(new FileOutputStream(file), UTF8);
                w2.write(text);
                w2.close();
                tmp.delete();
            }
        } catch (Exception e) {
            // 落盘失败不抛，避免聊天中断；与 Python 版无显式处理的行为一致
        }
    }

    private static byte[] readAll(File f) throws Exception {
        RandomAccessFile raf = new RandomAccessFile(f, "r");
        byte[] b = new byte[(int) raf.length()];
        raf.readFully(b);
        raf.close();
        return b;
    }
}