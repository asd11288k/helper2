package com.helper.app.core.context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Operit 风格上下文治理引擎：
 * 1. 自动过滤历史中的脏消息（失败占位、用户取消记录、空白消息、零宽字符），防止毒化后续对话。
 * 2. 严格对齐 user / assistant 角色交替，避免连续同角色消息导致上游报错或模型逻辑混乱。
 * 3. 按字符/Token 预算执行滑动窗口裁剪，始终保留最新且完整的问答对，防止长对话注意力涣散。
 */
public final class ContextManager {
    public static final int DEFAULT_MAX_HISTORY_CHARS = 24000;

    private ContextManager() {}

    public static JSONArray prepareHistory(JSONArray rawHistory, int maxChars) {
        JSONArray cleaned = new JSONArray();
        if (rawHistory == null || rawHistory.length() == 0) return cleaned;
        int budget = maxChars <= 0 ? DEFAULT_MAX_HISTORY_CHARS : maxChars;

        // 1. 过滤脏消息与系统占位，并剥离零宽字符
        List<JSONObject> valid = new ArrayList<JSONObject>();
        for (int i = 0; i < rawHistory.length(); i++) {
            JSONObject m = rawHistory.optJSONObject(i);
            if (m == null) continue;
            String role = m.optString("role", "").trim();
            if (!"user".equals(role) && !"assistant".equals(role)) continue;
            String content = stripZeroWidth(m.optString("content", "")).trim();
            if (content.length() == 0) continue;
            if (isDirtySystemPlaceholder(role, content)) continue;

            // 角色合并：避免连续两条同角色消息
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

        // 2. 去掉末尾孤立的未回答 user 消息（本轮新问题会单独追加）
        while (!valid.isEmpty() && "user".equals(valid.get(valid.size() - 1).optString("role", ""))) {
            valid.remove(valid.size() - 1);
        }

        // 3. 滑动窗口从最新往回累加，确保在预算内
        List<JSONObject> kept = new ArrayList<JSONObject>();
        int used = 0;
        for (int i = valid.size() - 1; i >= 0; i--) {
            JSONObject item = valid.get(i);
            int len = item.optString("content", "").length();
            if (used + len > budget && !kept.isEmpty()) {
                break;
            }
            kept.add(0, item);
            used += len;
        }

        // 确保窗口起点为 user（不以半截 assistant 开头）
        while (!kept.isEmpty() && "assistant".equals(kept.get(0).optString("role", ""))) {
            kept.remove(0);
        }

        for (int i = 0; i < kept.size(); i++) {
            cleaned.put(kept.get(i));
        }
        return cleaned;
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
