package com.helper.app.core.context;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * Operit 风格上下文治理与自动摘要引擎（v1.3.0）：
 * 1. 过滤报错脏占位，但完整保留“切后台/网络中断前”用户的上一条真实请求，并自动补全状态桥接，
 *    避免用户回来发“继续”时 AI 丢失上一轮上下文而误操作。
 * 2. 保留历史消息中已执行的工具摘要（如列举/创建/修改的文件路径），防止 AI 遗忘沙箱状态。
 * 3. 超出 Token 预算窗口时，自动将滑出窗口的早期对话提炼为结构化【早期对话记忆摘要】。
 */
public final class ContextManager {
    public static final int DEFAULT_MAX_HISTORY_CHARS = 24000;

    private ContextManager() {}

    public static JSONArray prepareHistory(JSONArray rawHistory, int maxChars) {
        return prepareHistory(rawHistory, maxChars, 0);
    }

    public static JSONArray prepareHistory(JSONArray rawHistory, int maxChars, int compressAfterRounds) {
        JSONArray cleaned = new JSONArray();
        if (rawHistory == null || rawHistory.length() == 0) return cleaned;
        int budget = maxChars <= 0 ? DEFAULT_MAX_HISTORY_CHARS : maxChars;

        List<JSONObject> valid = new ArrayList<JSONObject>();
        boolean lastWasInterrupted = false;
        for (int i = 0; i < rawHistory.length(); i++) {
            JSONObject m = rawHistory.optJSONObject(i);
            if (m == null) continue;
            String role = m.optString("role", "").trim();
            if (!"user".equals(role) && !"assistant".equals(role)) continue;
            String content = stripZeroWidth(m.optString("content", "")).trim();
            boolean isInterrupted = m.optBoolean("interrupted", false);
            if (isInterrupted && "assistant".equals(role)) {
                String iNote = m.optString("interruptNote", "用户取消了本轮生成");
                content = content.length() > 0
                        ? (content + "\n\n（系统记录：以上是你刚输出到一半的内容，随后" + iNote + "，请结合半成品与上下文自然续接）")
                        : ("（系统记录：" + iNote + "，尚未输出任何内容，也未完成上一条用户请求。若用户下一条发送「开始」「继续」「重新生成」等简短指令，请直接执行用户的上一条请求，不要反问或误以为已完成）");
            }
            if (content.length() == 0) continue;
            if (isDirtySystemPlaceholder(role, content)) {
                lastWasInterrupted = true;
                continue;
            }
            lastWasInterrupted = false;

// v1.3.6: 不在助手正文中附加 [本轮工具记录:...]，防止模型模仿输出到回复结尾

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

        // Operit 断点续接保护：若最后一条是未完成回复的用户消息，绝不删除该用户消息！
        // 而是补一条干净的助手断点说明，让下一轮用户说“继续”时 AI 清楚知道上一步要做什么。
        if (!valid.isEmpty() && "user".equals(valid.get(valid.size() - 1).optString("role", ""))) {
            String bridge = lastWasInterrupted
                    ? "（上一轮生成因网络波动或切换后台被中断，尚未执行完成；用户刚才的请求仍在等待继续处理，请勿误删已有文件。）"
                    : "（上一轮对话尚未生成回复，请结合用户上一条消息继续处理。）";
            try {
                valid.add(new JSONObject().put("role", "assistant").put("content", bridge));
            } catch (JSONException ignored) {}
        }

        List<JSONObject> kept = new ArrayList<JSONObject>();
        int used = 0;
        int cutIndex = valid.size();
        int maxRecentMsgs = compressAfterRounds > 0 ? Math.max(4, compressAfterRounds * 2) : Integer.MAX_VALUE;
        for (int i = valid.size() - 1; i >= 0; i--) {
            JSONObject item = valid.get(i);
            int len = item.optString("content", "").length();
            if ((kept.size() >= maxRecentMsgs || used + len > budget) && !kept.isEmpty()) {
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

    private static String summarizeToolCalls(JSONArray toolCalls) {
        if (toolCalls == null || toolCalls.length() == 0) return "";
        StringBuilder sb = new StringBuilder("[本轮工具记录: ");
        int max = Math.min(toolCalls.length(), 4);
        for (int i = 0; i < max; i++) {
            JSONObject tc = toolCalls.optJSONObject(i);
            if (tc == null) continue;
            if (i > 0) sb.append("; ");
            String name = tc.optString("tool", tc.optString("name", "tool"));
            boolean ok = tc.optBoolean("ok", true);
            sb.append(name).append(ok ? "(成功)" : "(失败)");
        }
        sb.append("]");
        return sb.toString();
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
