package com.helper.app.gateway;

import com.helper.app.Channels;
import com.helper.app.Store;
import com.helper.app.core.config.ConfigStore;
import com.helper.app.core.llm.OperitLlmClient;
import com.helper.app.core.memory.MemoryTableStore;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** v1.5.1：记忆表格后台自动/手动整理服务（A 方案：独立轻量 LLM 请求，严格 JSON 增删改，零正文污染）。 */
public final class MemoryTableService {
    private final Store store;
    private final Channels channels;
    private final ConfigStore configStore;
    private final MemoryTableStore tableStore;

    public MemoryTableService(Store store, Channels channels, ConfigStore configStore, MemoryTableStore tableStore) {
        this.store = store;
        this.channels = channels;
        this.configStore = configStore;
        this.tableStore = tableStore;
    }

    private static String stripThink(String s) {
        if (s == null) return "";
        return s.replace("\u200b", "")
                .replaceAll("(?is)<(think|thinking|reasoning|thought)>[\\s\\S]*?</\\1>", "")
                .trim();
    }

    private static String pickChannelModel(JSONObject c, String model) {
        if (c == null) return model == null ? "" : model;
        if (model != null && model.length() > 0) {
            JSONArray ms = c.optJSONArray("models");
            if (ms != null) {
                for (int i = 0; i < ms.length(); i++) {
                    if (model.equals(ms.optString(i, ""))) return model;
                }
            }
            if (model.equals(c.optString("model", ""))) return model;
        }
        return c.optString("model", "");
    }

    public JSONObject extractAndApply(String agentId, String sessionId, String activeChannelId, String activeModel) {
        JSONArray tables = tableStore.getTables(agentId, sessionId);
        // 收集启用的表格定义与当前行
        JSONArray enabledTables = new JSONArray();
        for (int i = 0; i < tables.length(); i++) {
            JSONObject t = tables.optJSONObject(i);
            if (t != null && t.optBoolean("enabled", true)) enabledTables.put(t);
        }
        if (enabledTables.length() == 0) {
            return resultObj(200, true, 0, tables, "");
        }

        // 读取最近 8 条消息用于提取变更
        StringBuilder dialog = new StringBuilder();
        synchronized (store) {
            JSONObject s = store.findSession(agentId, sessionId);
            if (s == null) return resultObj(404, false, 0, tables, "session not found");
            JSONArray msgs = s.optJSONArray("messages");
            if (msgs == null || msgs.length() == 0) {
                return resultObj(400, false, 0, tables, "当前会话为空，暂无可整理内容");
            }
            int start = Math.max(0, msgs.length() - 8);
            for (int i = start; i < msgs.length(); i++) {
                JSONObject m = msgs.optJSONObject(i);
                if (m == null) continue;
                String r = "user".equals(m.optString("role", "")) ? "用户" : "助手";
                String c = stripThink(m.optString("content", "")).replace('\n', ' ');
                if (c.length() > 420) c = c.substring(0, 420) + "…";
                if (c.length() > 0) dialog.append(r).append("：").append(c).append("\n");
            }
        }
        if (dialog.length() == 0) return resultObj(400, false, 0, tables, "暂无可整理对话");

        // 选择填表模型：优先 prefs.memTableChannelId / memTableModel；未指定则跟随当前对话模型
        JSONObject prefs = configStore.readPrefsJson();
        String chId = prefs.optString("memTableChannelId", "").trim();
        String mdl = prefs.optString("memTableModel", "").trim();
        if (chId.length() == 0) {
            chId = (activeChannelId != null && activeChannelId.length() > 0)
                    ? activeChannelId
                    : prefs.optString("lastChannelId", channels == null ? "builtin" : channels.defaultId());
        }
        if (mdl.length() == 0) {
            mdl = (activeModel != null && activeModel.length() > 0)
                    ? activeModel
                    : prefs.optString("lastModel", "");
        }
        JSONObject ch = channels == null ? null : channels.find(chId);
        if (ch == null || !ch.optBoolean("enabled", true) || "builtin".equals(ch.optString("id", ""))
                || ch.optString("baseUrl", "").length() == 0) {
            return resultObj(400, false, 0, tables, "请先选择有效的外部模型渠道用于自动填表");
        }

        String useModel = pickChannelModel(ch, mdl);
        int updatedCount = 0;
        try {
            JSONArray reqMsgs = new JSONArray();
            reqMsgs.put(new JSONObject().put("role", "system").put("content",
                    "你是结构化记忆表格维护专家。请对比「当前记忆表格」和「最近对话」，只提取有明确事实依据的新增、变更或失效信息。\n"
                    + "规则：\n"
                    + "1) 不要重复添加表格里已存在的相同条目；若条目状态变化请用 update 更新对应 rowIndex（从 0 开始）；\n"
                    + "2) 每条 values 数组长度必须与目标表格的 columns 数量严格一致；\n"
                    + "3) 如果最近对话没有任何值得记入表格的新信息，返回 {\"ops\":[]}；\n"
                    + "4) 严格只输出纯 JSON，不要任何解释或代码块标记，格式：\n"
                    + "{\"ops\":[{\"op\":\"add\",\"tableId\":\"t_rel\",\"values\":[\"...\"]},{\"op\":\"update\",\"tableId\":\"t_rel\",\"rowIndex\":0,\"values\":[\"...\"]},{\"op\":\"delete\",\"tableId\":\"t_task\",\"rowIndex\":0}]}"));
            reqMsgs.put(new JSONObject().put("role", "user").put("content",
                    "【当前记忆表格】\n" + enabledTables.toString() + "\n\n【最近对话】\n" + dialog.toString()));

            OperitLlmClient.LlmResponse lr = OperitLlmClient.chatWithTools(
                    ch.optString("baseUrl", ""), ch.optString("apiKey", ""), useModel, reqMsgs, null, "");
            if (lr == null || !lr.ok || lr.content == null) {
                return resultObj(500, false, 0, tables, lr == null ? "请求失败" : (lr.error == null ? "请求失败" : lr.error));
            }
            String txt = stripThink(lr.content);
            int jb = txt.indexOf('{'), je = txt.lastIndexOf('}');
            if (jb >= 0 && je > jb) {
                JSONObject parsed = new JSONObject(txt.substring(jb, je + 1));
                JSONArray ops = parsed.optJSONArray("ops");
                if (ops != null && ops.length() > 0) {
                    updatedCount = applyOps(tables, ops);
                    if (updatedCount > 0) tableStore.setTables(agentId, sessionId, tables);
                }
            }
        } catch (Exception e) {
            return resultObj(500, false, 0, tables, "解析填表结果失败：" + e.getMessage());
        }
        return resultObj(200, true, updatedCount, tableStore.getTables(agentId, sessionId), "");
    }

    private static int applyOps(JSONArray tables, JSONArray ops) {
        int changed = 0;
        for (int i = 0; i < ops.length(); i++) {
            JSONObject opObj = ops.optJSONObject(i);
            if (opObj == null) continue;
            String op = opObj.optString("op", "").trim().toLowerCase();
            String tid = opObj.optString("tableId", "").trim();
            JSONObject target = null;
            for (int t = 0; t < tables.length(); t++) {
                JSONObject cand = tables.optJSONObject(t);
                if (cand != null && tid.equals(cand.optString("id", ""))) { target = cand; break; }
            }
            if (target == null) continue;
            JSONArray cols = target.optJSONArray("columns");
            JSONArray rows = target.optJSONArray("rows");
            if (cols == null || cols.length() == 0) continue;
            if (rows == null) {
                rows = new JSONArray();
                try { target.put("rows", rows); } catch (JSONException ignored) {}
            }
            int colN = cols.length();
            if ("add".equals(op)) {
                JSONArray vals = normalizeRow(opObj.optJSONArray("values"), colN);
                if (vals != null) { rows.put(vals); changed++; }
            } else if ("update".equals(op)) {
                int rIdx = opObj.optInt("rowIndex", -1);
                JSONArray vals = normalizeRow(opObj.optJSONArray("values"), colN);
                if (rIdx >= 0 && rIdx < rows.length() && vals != null) {
                    try { rows.put(rIdx, vals); changed++; } catch (JSONException ignored) {}
                }
            } else if ("delete".equals(op)) {
                int rIdx = opObj.optInt("rowIndex", -1);
                if (rIdx >= 0 && rIdx < rows.length()) {
                    JSONArray next = new JSONArray();
                    for (int r = 0; r < rows.length(); r++) if (r != rIdx) next.put(rows.opt(r));
                    try { target.put("rows", next); changed++; } catch (JSONException ignored) {}
                }
            }
        }
        return changed;
    }

    private static JSONArray normalizeRow(JSONArray raw, int colN) {
        if (raw == null) return null;
        JSONArray out = new JSONArray();
        boolean nonEmpty = false;
        for (int c = 0; c < colN; c++) {
            String v = raw.optString(c, "").trim();
            if (v.length() > 0) nonEmpty = true;
            out.put(v);
        }
        return nonEmpty ? out : null;
    }

    private static JSONObject resultObj(int code, boolean ok, int updatedCount, JSONArray tables, String error) {
        JSONObject o = new JSONObject();
        try {
            o.put("_code", code).put("ok", ok).put("updatedCount", updatedCount).put("tables", tables);
            if (error != null && error.length() > 0) o.put("error", error);
        } catch (JSONException ignored) {}
        return o;
    }
}
