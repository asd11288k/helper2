package com.helper.app.gateway;

import com.helper.app.Channels;
import com.helper.app.Store;
import com.helper.app.core.config.ConfigStore;
import com.helper.app.core.llm.OperitLlmClient;
import com.helper.app.core.memory.MemoryStore;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** v1.5.0：从 LocalGateway 抽离的长期记忆提炼与四段式上下文压缩服务。 */
public final class SessionSummaryService {
    private final Store store;
    private final Channels channels;
    private final ConfigStore configStore;
    private final MemoryStore memoryStore;

    public SessionSummaryService(Store store, Channels channels, ConfigStore configStore, MemoryStore memoryStore) {
        this.store = store;
        this.channels = channels;
        this.configStore = configStore;
        this.memoryStore = memoryStore;
    }

    private static String stripZeroWidth(String s) {
        return s == null ? "" : s.replace("\u200b", "");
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

    public JSONObject memorizeSession(String aid, String sid) {
        StringBuilder dialog = new StringBuilder();
        String fallbackTitle = "对话重点";
        synchronized (store) {
            JSONObject s = store.findSession(aid, sid);
            if (s == null) return errObj(404, "session not found");
            fallbackTitle = s.optString("name", "对话重点");
            JSONArray msgs = s.optJSONArray("messages");
            if (msgs == null || msgs.length() == 0) return errObj(400, "当前会话为空，无可提炼内容");
            int start = Math.max(0, msgs.length() - 16);
            for (int i = start; i < msgs.length(); i++) {
                JSONObject m = msgs.optJSONObject(i);
                if (m == null) continue;
                String r = "user".equals(m.optString("role", "")) ? "用户" : "助手";
                String c = stripZeroWidth(m.optString("content", ""))
                        .replaceAll("(?is)<(think|thinking|reasoning|thought)>[\\s\\S]*?</\\1>", "")
                        .replace('\n', ' ').trim();
                if (c.length() > 360) c = c.substring(0, 360) + "…";
                if (c.length() > 0) dialog.append(r).append("：").append(c).append("\n");
            }
        }
        String rawDialog = dialog.toString().trim();
        if (rawDialog.length() == 0) return errObj(400, "暂无可提炼内容");

        String finalTitle = fallbackTitle;
        String finalContent = "";
        String finalTags = "核心记忆";
        try {
            String chId = configStore.readPrefsJson().optString("lastChannelId", channels == null ? "builtin" : channels.defaultId());
            JSONObject ch = channels == null ? null : channels.find(chId);
            if (ch != null && ch.optBoolean("enabled", true) && !"builtin".equals(ch.optString("id", ""))
                    && ch.optString("baseUrl", "").length() > 0 && ch.optString("model", "").length() > 0) {
                JSONArray reqMsgs = new JSONArray();
                reqMsgs.put(new JSONObject().put("role", "system").put("content",
                        "你是高精度长期记忆提炼专家。请深度分析对话，绝不遗漏任何重要信息，重点提取：\n"
                        + "1) 用户的明确偏好、习惯、身份或长期设定；\n"
                        + "2) 关键事实、人名、地名、时间、数值、专有名词、文件路径或配置参数；\n"
                        + "3) 已达成的核心结论、重要决定与待办事项。\n"
                        + "去除寒暄与重复过程，只输出严格 JSON："
                        + "{\"title\":\"不超过12字的精准主题标题\",\"content\":\"分点列出完整要点（用；或换行分隔，保留具体细节，120-260字）\",\"tags\":\"2-3个逗号分隔关键词\"}"));
                reqMsgs.put(new JSONObject().put("role", "user").put("content", rawDialog));
                OperitLlmClient.LlmResponse lr = OperitLlmClient.chatWithTools(
                        ch.optString("baseUrl", ""), ch.optString("apiKey", ""),
                        pickChannelModel(ch, configStore.readPrefsJson().optString("lastModel", "")),
                        reqMsgs, null, "");
                if (lr != null && lr.ok && lr.content != null) {
                    String txt = lr.content.trim();
                    int jb = txt.indexOf('{'), je = txt.lastIndexOf('}');
                    if (jb >= 0 && je > jb) {
                        JSONObject parsed = new JSONObject(txt.substring(jb, je + 1));
                        String pt = parsed.optString("title", "").trim();
                        String pc = parsed.optString("content", "").trim();
                        String pg = parsed.optString("tags", "").trim();
                        if (pt.length() > 0) finalTitle = pt;
                        if (pc.length() > 0) finalContent = pc;
                        if (pg.length() > 0) finalTags = pg;
                    }
                }
            }
        } catch (Exception ignored) {}

        if (finalContent.length() == 0) {
            finalContent = rawDialog.length() > 220 ? (rawDialog.substring(0, 220) + "…") : rawDialog;
        }
        JSONObject saved = memoryStore.saveMemory(finalTitle, finalContent, finalTags);
        if (saved == null) return errObj(400, "提炼失败");
        JSONObject out = new JSONObject();
        try { out.put("_code", 200).put("ok", true).put("memory", saved); } catch (JSONException ignored) {}
        return out;
    }

    public String summarizeMessagesWithLlm(JSONArray msgs, int compressCount) {
        StringBuilder dialog = new StringBuilder();
        if (msgs != null) {
            int limit = Math.min(compressCount, msgs.length());
            for (int i = 0; i < limit; i++) {
                JSONObject m = msgs.optJSONObject(i);
                if (m == null) continue;
                String r = "user".equals(m.optString("role", "")) ? "用户" : "助手";
                String c = stripZeroWidth(m.optString("content", ""))
                        .replaceAll("(?is)<(think|thinking|reasoning|thought)>[\\s\\S]*?</\\1>", "")
                        .replace('\n', ' ').trim();
                if (c.length() > 360) c = c.substring(0, 360) + "…";
                if (c.length() > 0) dialog.append(r).append("：").append(c).append("\n");
            }
        }
        String rawDialog = dialog.toString().trim();
        String summary = "";
        try {
            String chId = configStore.readPrefsJson().optString("lastChannelId", channels == null ? "builtin" : channels.defaultId());
            JSONObject ch = channels == null ? null : channels.find(chId);
            if (ch != null && ch.optBoolean("enabled", true) && !"builtin".equals(ch.optString("id", ""))
                    && ch.optString("baseUrl", "").length() > 0 && ch.optString("model", "").length() > 0) {
                JSONArray reqMsgs = new JSONArray();
                reqMsgs.put(new JSONObject().put("role", "system").put("content",
                        "你是高精度对话上下文压缩专家（四段式摘要协议）。请将下方早期对话高保真浓缩为结构化续接摘要，绝不遗漏重要名称、数字、设定、约束条件或结论：\n"
                        + "1. 【核心目标与背景】当前在做什么、角色或任务背景；\n"
                        + "2. 【关键事实与偏好】已确认的具体事实、人名/数字/参数、用户偏好与雷区；\n"
                        + "3. 【重要决策与产物】已确定的方案、结果、修改项或关键进展；\n"
                        + "4. 【待办与未完成】尚未解决的问题或下一步计划。\n"
                        + "要求：简洁有力、直接输出上述四段（无内容段可略过），总字数控制在 220-380 字，不要寒暄或客套。"));
                reqMsgs.put(new JSONObject().put("role", "user").put("content", rawDialog));
                OperitLlmClient.LlmResponse lr = OperitLlmClient.chatWithTools(
                        ch.optString("baseUrl", ""), ch.optString("apiKey", ""),
                        pickChannelModel(ch, configStore.readPrefsJson().optString("lastModel", "")),
                        reqMsgs, null, "");
                if (lr != null && lr.ok && lr.content != null && lr.content.trim().length() > 0) {
                    summary = lr.content.trim();
                }
            }
        } catch (Exception ignored) {}
        if (summary.length() == 0) {
            summary = rawDialog.length() > 320 ? (rawDialog.substring(0, 320) + "…") : rawDialog;
        }
        return summary;
    }

    public JSONObject compressSession(String aid, String sid) {
        JSONArray msgsCopy = new JSONArray();
        int totalMsgs = 0;
        int compressCount = 0;
        synchronized (store) {
            JSONObject s = store.findSession(aid, sid);
            if (s == null) return errObj(404, "session not found");
            JSONArray msgs = s.optJSONArray("messages");
            totalMsgs = msgs == null ? 0 : msgs.length();
            if (totalMsgs < 4) return errObj(400, "当前对话消息少于 4 条，暂无需压缩");
            compressCount = Math.max(2, totalMsgs - 4);
            for (int i = 0; i < compressCount; i++) msgsCopy.put(msgs.opt(i));
        }
        String summary = summarizeMessagesWithLlm(msgsCopy, compressCount);
        synchronized (store) {
            if (!store.applyCompression(aid, sid, compressCount, summary)) {
                return errObj(500, "压缩写入失败");
            }
        }
        JSONObject out = new JSONObject();
        try {
            out.put("_code", 200).put("ok", true).put("compressedCount", compressCount).put("summary", summary);
        } catch (JSONException ignored) {}
        return out;
    }

    private static JSONObject errObj(int code, String msg) {
        JSONObject o = new JSONObject();
        try { o.put("_code", code).put("error", msg); } catch (JSONException ignored) {}
        return o;
    }
}
