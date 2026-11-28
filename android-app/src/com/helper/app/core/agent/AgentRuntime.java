package com.helper.app.core.agent;

import com.helper.app.core.log.AppLogger;
import com.helper.app.core.tool.ToolCallParser;
import com.helper.app.core.tool.ToolOutputGuard;
import com.helper.app.core.tool.ToolRegistry;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * Operit 风格智能体执行内核（AgentRuntime）：
 * 1. 指数退避重试（针对超时、429、5xx 等可重试上游错误，1s -> 2s -> 4s，最多 3 次）
 * 2. 双协议工具调用解析（方括号 JSON + Operit XML）与 JSON 截断自愈
 * 3. 单轮多工具执行 + 重复调用死循环检测
 * 4. 大输出自动落盘保护（ToolOutputGuard）与全链路结构化日志审计
 */
public final class AgentRuntime {
    public static final int MAX_ROUNDS = 8;
    public static final int MAX_RETRY_ATTEMPTS = 3;

    public interface UpstreamInvoker {
        String invoke(String prompt, JSONArray extraMessages) throws Exception;
    }

    private final ToolRegistry registry;
    private final ToolOutputGuard outputGuard;
    private final AppLogger logger;

    public AgentRuntime(ToolRegistry registry, ToolOutputGuard outputGuard, AppLogger logger) {
        this.registry = registry;
        this.outputGuard = outputGuard;
        this.logger = logger;
    }

    public String run(String userPrompt, UpstreamInvoker invoker, JSONArray traceOut) {
        if (invoker == null) return "请求失败: 无可用上游";
        JSONArray feedback = new JSONArray();
        String currentPrompt = userPrompt;
        String lastSignature = "";
        int sameCallCount = 0;

        for (int round = 0; round < MAX_ROUNDS; round++) {
            String reply = invokeWithRetry(invoker, currentPrompt, feedback, round + 1);
            if (isFatalReply(reply)) {
                return reply == null ? "AI返回空内容" : reply;
            }

            JSONArray toolList = registry == null ? new JSONArray() : registry.listJson();
            List<ToolCallParser.ParsedCall> calls = ToolCallParser.parseAll(reply, toolList);
            if (calls.isEmpty()) {
                return ToolCallParser.stripToolSyntax(reply);
            }

            if (registry == null) {
                return ToolCallParser.stripToolSyntax(reply) + "\n\n（工具子系统未启用，无法执行调用）";
            }

            StringBuilder roundFeedback = new StringBuilder();
            for (int ci = 0; ci < calls.size(); ci++) {
                ToolCallParser.ParsedCall call = calls.get(ci);
                String sig = call.normalizedId + ":" + call.args.toString();
                if (sig.equals(lastSignature)) {
                    sameCallCount++;
                    if (sameCallCount >= 2) {
                        if (logger != null) logger.warn("AGENT", "Detected repeated tool call loop: " + sig);
                        roundFeedback.append("[系统提醒] 你已连续多次用完全相同的参数调用工具 ")
                                .append(call.normalizedId)
                                .append("，请停止重复调用，直接根据已有信息给出最终回答。\n");
                        continue;
                    }
                } else {
                    lastSignature = sig;
                    sameCallCount = 0;
                }

                long t0 = System.currentTimeMillis();
                JSONObject result;
                if (call.hasError()) {
                    result = new JSONObject();
                    try {
                        result.put("ok", false)
                              .put("error", call.parseError)
                              .put("hint", "请修正参数格式后重试，确保 JSON 合法或使用 <tool name=\"...\"><param name=\"...\">...</param></tool> 格式。");
                    } catch (JSONException ignored) {}
                } else {
                    result = registry.execute(call.normalizedId, call.args);
                }
                long elapsed = System.currentTimeMillis() - t0;

                if (traceOut != null) {
                    appendTrace(traceOut, round + 1, call, result, elapsed);
                }

                String guarded = outputGuard != null
                        ? outputGuard.guard(call.normalizedId, result)
                        : result.toString();
                roundFeedback.append("[工具 ").append(call.normalizedId).append(" 执行结果]\n")
                        .append(guarded).append("\n\n");
            }

            roundFeedback.append("请基于以上真实工具结果继续完成任务；若信息已充分，请直接输出最终答案，不要再输出工具指令。");
            try {
                feedback.put(new JSONObject().put("role", "user").put("content", roundFeedback.toString()));
            } catch (JSONException ignored) {}
            currentPrompt = "继续完成用户任务：" + userPrompt;
        }

        if (logger != null) logger.warn("AGENT", "Reached max tool rounds: " + MAX_ROUNDS);
        return "已连续执行 " + MAX_ROUNDS + " 轮工具仍未得到最终答案，请缩小任务范围后重试。";
    }

    private String invokeWithRetry(UpstreamInvoker invoker, String prompt, JSONArray feedback, int round) {
        String lastReply = "请求失败: 未知错误";
        for (int attempt = 1; attempt <= MAX_RETRY_ATTEMPTS; attempt++) {
            try {
                String reply = invoker.invoke(prompt, feedback);
                if (!isRetryableReply(reply)) {
                    return reply;
                }
                lastReply = reply;
                if (attempt < MAX_RETRY_ATTEMPTS) {
                    long backoffMs = (1L << (attempt - 1)) * 1000L; // 1s, 2s
                    if (logger != null) {
                        JSONObject meta = new JSONObject();
                        try {
                            meta.put("round", round).put("attempt", attempt).put("backoffMs", backoffMs);
                        } catch (JSONException ignored) {}
                        logger.warn("AGENT", "Retryable upstream error, backing off: " + brief(reply), meta);
                    }
                    try { Thread.sleep(backoffMs); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return reply;
                    }
                }
            } catch (Exception e) {
                lastReply = "请求失败: " + e.getMessage();
                if (logger != null) logger.error("AGENT", "Upstream exception on attempt " + attempt, e);
                if (attempt < MAX_RETRY_ATTEMPTS) {
                    long backoffMs = (1L << (attempt - 1)) * 1000L;
                    try { Thread.sleep(backoffMs); } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        return lastReply;
                    }
                }
            }
        }
        return lastReply;
    }

    private static boolean isRetryableReply(String reply) {
        if (reply == null || reply.length() == 0) return true;
        if (!reply.startsWith("请求失败")) return false;
        String low = reply.toLowerCase();
        return low.indexOf("429") >= 0
                || low.indexOf("500") >= 0
                || low.indexOf("502") >= 0
                || low.indexOf("503") >= 0
                || low.indexOf("504") >= 0
                || low.indexOf("timeout") >= 0
                || low.indexOf("timed out") >= 0
                || low.indexOf("reset") >= 0
                || low.indexOf("eof") >= 0;
    }

    private static boolean isFatalReply(String reply) {
        return reply == null
                || reply.startsWith("请求失败")
                || "AI返回空内容".equals(reply)
                || reply.startsWith("未配置上游")
                || reply.startsWith("内置模型不支持图片识别");
    }

    private static void appendTrace(
            JSONArray trace, int round, ToolCallParser.ParsedCall call, JSONObject result, long elapsedMs) {
        try {
            JSONObject rec = new JSONObject();
            rec.put("round", round);
            rec.put("tool", call.normalizedId);
            rec.put("rawId", call.rawId);
            rec.put("format", call.format);
            rec.put("args", call.args);
            rec.put("elapsedMs", elapsedMs);
            JSONArray rs = result.optJSONArray("results");
            rec.put("resultCount", rs == null ? 0 : rs.length());
            rec.put("ok", result.optBoolean("ok", !result.has("error")));
            rec.put("error", result.optString("error", ""));
            rec.put("source", result.optString("source", ""));
            String full = result.toString();
            rec.put("result", full.length() > 3000 ? full.substring(0, 3000) + "…（已截断）" : full);
            trace.put(rec);
        } catch (JSONException ignored) {}
    }

    private static String brief(String s) {
        if (s == null) return "";
        return s.length() > 100 ? s.substring(0, 100) + "…" : s;
    }
}
