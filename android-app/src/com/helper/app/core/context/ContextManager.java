package com.helper.app.core.context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Operit 风格上下文治理与自动摘要引擎：
 * 1. 自动过滤历史脏消息（报错占位、取消记录、空消息、零宽字符），防止毒化后续对话。
 * 2. 严格对齐 user / assistant 角色交替。
 * 3. 超出 Token 预算窗口时，自动将滑出窗口的早期对话提炼为结构化【早期对话记忆摘要】保留在头部，避免长对话“失忆”。
 */
public final class ContextManager {
    public static final int DEFAULT_MAX_HISTORY_CHARS = 24000;

    private ContextManager() {}

    public static JSONArray prepareHistory(JSONArray rawHistory, int maxChars) {
        JSONArray cleaned = new JSONArray();
        if (rawHistory == null || rawHistory.length() == 0) return cleaned;
        int budget = maxChars <= 0 ? DEFAULT_MAX_HISTORY_CHARS : maxChars;

        List<JSONObject> valid = new ArrayList<JSONObject>();
        for (int i = 0; i < rawHistory.length(); i++) {
            JSONObject m = rawHistory.optJSONObject(i);
            if (m == null) continue;
            String role = m.optString("role", "").trim();
            if (!"user".equals(role) && !"assistant".equals(role)) continue;
            String content = stripZeroWidth(m.optString("content", "")).trim();
            if (content.length() == 0) continue;
            if (isDirtySystemPlaceholder(role, content)) continue;

            if (!valid.isEmpty()) {
                JSONObject prev = valid.get(valid.size() - 1);
                if (role.equals(prev.optString("role", ""))) {
                    try {
                        prev.put("content", prev.optString("content", "") + "\n" + content);
                    } catch (JSONException ignored) {}
                    continue;
                }
            }
            try {
                valid.add(new JSONObject().put("role", role).put("content", content));
            } catch (JSONException ignored) {}
        }

        while (!valid.isEmpty() && "user".equals(valid.get(valid.size() - 1).optString("role", ""))) {
            valid.remove(valid.size() - 1);
        }

        List<JSONObject> kept = new ArrayList<JSONObject>();
        int used = 0;
        int cutIndex = valid.size();
        for (int i = valid.size() - 1; i >= 0; i--) {
            JSONObject item = valid.get(i);
            int len = item.optString("content", "").length();
            if (used + len > budget && !kept.isEmpty()) {
                break;
            }
            kept.add(0, item);
            used += len;
            cutIndex = i;
        }

        while (!kept.isEmpty() && "assistant".equals(kept.get(0).optString("role", ""))) {
            kept.remove(0);
            cutIndex++;
        }

        // 若有早期对话被滑出窗口，提炼为 Operit 风格结构化摘要，防止长对话失忆
        if (cutIndex > 0) {
            String summary = buildEarlySummary(valid, cutIndex);
            if (summary.length() > 0) {
                try {
                    cleaned.put(new JSONObject().put("role", "user").put("content", summary));
                    cleaned.put(new JSONObject().put("role", "assistant").put("content", "已了解早期对话摘要，我将结合这些背景继续为你服务。"));
                } catch (JSONException ignored) {}
            }
        }

        for (int i = 0; i < kept.size(); i++) {
            cleaned.put(kept.get(i));
        }
        return cleaned;
    }

    private static String buildEarlySummary(List<JSONObject> valid, int cutIndex) {
        StringBuilder sb = new StringBuilder();
        sb.append("【早期对话记忆摘要（共浓缩 ").append(cutIndex).append(" 条历史消息）】\n");
        int shown = 0;
        for (int i = 0; i < cutIndex && shown < 10; i++) {
            JSONObject m = valid.get(i);
            String role = "user".equals(m.optString("role", "")) ? "用户" : "助手";
            String c = m.optString("content", "").replace('\n', ' ').trim();
            if (c.length() > 90) c = c.substring(0, 90) + "…";
            sb.append("- ").append(role).append("：").append(c).append("\n");
            shown++;
        }
        return sb.toString().trim();
    }

    private static boolean isDirtySystemPlaceholder(String role, String content) {
        if (!"assistant".equals(role)) return false;
        return content.startsWith("（本轮回答未完成：")
                || content.startsWith("（系统记录：")
                || content.startsWith("请求失败:")
                || "AI返回空内容".equals(content);
    }

    public static String stripZeroWidth(String s) {
        if (s == null || s.length() == 0) return "";
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c != '\u200b') sb.append(c);
        }
        return sb.toString();
    }
}
