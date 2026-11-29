package com.helper.app.core.agent;

import com.helper.app.core.llm.OperitLlmClient;
import com.helper.app.core.log.AppLogger;
import com.helper.app.core.tool.ToolCallParser;
import com.helper.app.core.tool.ToolOutputGuard;
import com.helper.app.core.tool.ToolRegistry;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.List;

/**
 * Operit 原生 Function Calling + 真流式进度回调执行器。
 * 支持同步调用与 SSE 流式事件回调（onStatus / onThink / onDelta）。
 */
public final class OperitAgentExecutor {
    public static final int MAX_ROUNDS = 8;
    public static final int MAX_RETRY = 3;

    public interface EventSink {
        void onStatus(String message);
        void onThink(String chunk);
        void onDelta(String chunk);
    }

    private final ToolRegistry registry;
    private final ToolOutputGuard outputGuard;
    private final AppLogger logger;

    public OperitAgentExecutor(ToolRegistry registry, ToolOutputGuard outputGuard, AppLogger logger) {
        this.registry = registry;
        this.outputGuard = outputGuard;
        this.logger = logger;
    }

    public String runOpenAiNative(
            String baseUrl, String apiKey, String model,
            String systemPrompt, JSONArray cleanHistory,
            String userPrompt, JSONArray images,
            String reasoningEffort, boolean enableTools,
            JSONArray traceOut) {
        return runOpenAiNative(baseUrl, apiKey, model, systemPrompt, cleanHistory,
                userPrompt, images, reasoningEffort, enableTools, traceOut, null);
    }

    public String runOpenAiNative(
            String baseUrl, String apiKey, String model,
            String systemPrompt, JSONArray cleanHistory,
            String userPrompt, JSONArray images,
            String reasoningEffort, boolean enableTools,
            JSONArray traceOut, final EventSink sink) {

        JSONArray messages = new JSONArray();
        try {
            if (systemPrompt != null && systemPrompt.trim().length() > 0) {
                messages.put(new JSONObject().put("role", "system").put("content", systemPrompt));
            }
            if (cleanHistory != null) {
                for (int i = 0; i < cleanHistory.length(); i++) {
                    Object o = cleanHistory.opt(i);
                    if (o != null) messages.put(o);
                }
            }
            messages.put(buildUserMessage(userPrompt, images));
        } catch (JSONException ignored) {}

        JSONArray openAiTools = (enableTools && registry != null)
                ? OperitLlmClient.buildOpenAiTools(registry.listJson())
                : null;

        String lastSig = "";
        int repeatCount = 0;

        for (int round = 0; round < MAX_ROUNDS; round++) {
            if (sink != null) {
                sink.onStatus(round == 0 ? "正在思考…" : ("第 " + (round + 1) + " 轮推理中…"));
            }
            OperitLlmClient.StreamCallback streamCb = sink == null ? null : new OperitLlmClient.StreamCallback() {
                public void onDelta(String text) { sink.onDelta(text); }
                public void onThink(String text) { sink.onThink(text); }
            };

            OperitLlmClient.LlmResponse resp = callWithRetry(
                    baseUrl, apiKey, model, messages, openAiTools, reasoningEffort, round + 1, streamCb, sink);
            if (!resp.ok) {
                return resp.error.length() > 0 ? resp.error : "请求失败: 上游无响应";
            }

            if (resp.hasToolCalls() && registry != null) {
                try {
                    JSONObject assistantMsg = new JSONObject();
                    assistantMsg.put("role", "assistant");
                    assistantMsg.put("content", resp.content.length() > 0 ? resp.content : JSONObject.NULL);
                    assistantMsg.put("tool_calls", resp.toolCalls);
                    messages.put(assistantMsg);
                } catch (JSONException ignored) {}

                for (int i = 0; i < resp.toolCalls.length(); i++) {
                    JSONObject tc = resp.toolCalls.optJSONObject(i);
                    if (tc == null) continue;
                    String tcId = tc.optString("id", "call_" + round + "_" + i);
                    JSONObject fn = tc.optJSONObject("function");
                    String rawName = fn == null ? "" : fn.optString("name", "");
                    String rawArgs = fn == null ? "{}" : fn.optString("arguments", "{}");
                    String toolId = ToolCallParser.normalizeId(rawName, registry.listJson());

                    if (sink != null) sink.onStatus("⚒ 正在执行工具：" + friendlyToolName(toolId) + "…");

                    JSONObject argsObj;
                    try {
                        argsObj = new JSONObject(rawArgs.trim().length() == 0 ? "{}" : rawArgs);
                    } catch (Exception e) {
                        argsObj = new JSONObject();
                    }

                    String sig = toolId + ":" + argsObj.toString();
                    JSONObject result;
                    long t0 = System.currentTimeMillis();
                    if (sig.equals(lastSig) && ++repeatCount >= 2) {
                        result = makeErr("重复调用相同工具，请直接根据已有结果作答");
                    } else {
                        if (!sig.equals(lastSig)) { lastSig = sig; repeatCount = 0; }
                        result = registry.execute(toolId, argsObj);
                    }
                    long elapsed = System.currentTimeMillis() - t0;

                    if (sink != null) {
                        boolean ok = result.optBoolean("ok", !result.has("error"));
                        sink.onStatus((ok ? "✅ " : "⚠️ ") + friendlyToolName(toolId) + " 完成（" + elapsed + "ms）");
                    }
                    if (traceOut != null) {
                        recordTrace(traceOut, round + 1, toolId, rawName, "native", argsObj, result, elapsed);
                    }
                    String guarded = outputGuard != null ? outputGuard.guard(toolId, result) : result.toString();
                    try {
                        messages.put(new JSONObject()
                                .put("role", "tool")
                                .put("tool_call_id", tcId)
                                .put("name", toolId)
                                .put("content", guarded));
                    } catch (JSONException ignored) {}
                }
                continue;
            }

            if (enableTools && registry != null) {
                List<ToolCallParser.ParsedCall> textCalls = ToolCallParser.parseAll(resp.content, registry.listJson());
                if (!textCalls.isEmpty()) {
                    try {
                        messages.put(new JSONObject().put("role", "assistant").put("content", resp.content));
                    } catch (JSONException ignored) {}
                    StringBuilder fb = new StringBuilder();
                    for (int ci = 0; ci < textCalls.size(); ci++) {
                        ToolCallParser.ParsedCall c = textCalls.get(ci);
                        if (sink != null) sink.onStatus("⚒ 正在执行工具：" + friendlyToolName(c.normalizedId) + "…");
                        long t0 = System.currentTimeMillis();
                        JSONObject result = c.hasError()
                                ? makeErr(c.parseError)
                                : registry.execute(c.normalizedId, c.args);
                        long elapsed = System.currentTimeMillis() - t0;
                        if (traceOut != null) {
                            recordTrace(traceOut, round + 1, c.normalizedId, c.rawId, c.format, c.args, result, elapsed);
                        }
                        String guarded = outputGuard != null ? outputGuard.guard(c.normalizedId, result) : result.toString();
                        fb.append("工具 ").append(c.normalizedId).append(" 返回结果：\n").append(guarded).append("\n\n");
                    }
                    fb.append("请根据以上工具结果直接回答用户问题。");
                    try {
                        messages.put(new JSONObject().put("role", "user").put("content", fb.toString()));
                    } catch (JSONException ignored) {}
                    continue;
                }
            }

            return sanitizeFinalAnswer(resp.formattedAnswer());
        }

        return "已连续执行 " + MAX_ROUNDS + " 轮工具仍未得出最终答复，请简化问题后重试。";
    }

    private static String friendlyToolName(String id) {
        if ("search_web".equals(id)) return "搜索网页";
        if ("fetch_web".equals(id)) return "抓取网页";
        if ("read_file".equals(id)) return "读取文件";
        if ("write_file".equals(id)) return "写入文件";
        if ("edit_file".equals(id)) return "编辑文件";
        if ("delete_file".equals(id)) return "删除文件";
        if ("list_files".equals(id)) return "列出文件";
        if ("search_files".equals(id)) return "搜索文件";
        if ("save_memory".equals(id)) return "保存记忆";
        if ("search_memory".equals(id)) return "检索记忆";
        if ("now".equals(id)) return "获取时间";
        return id;
    }

    private OperitLlmClient.LlmResponse callWithRetry(
            String baseUrl, String apiKey, String model,
            JSONArray messages, JSONArray openAiTools, String reasoningEffort, int round,
            OperitLlmClient.StreamCallback streamCb, EventSink sink) {
        OperitLlmClient.LlmResponse last = null;
        for (int attempt = 1; attempt <= MAX_RETRY; attempt++) {
            last = OperitLlmClient.chatWithTools(baseUrl, apiKey, model, messages, openAiTools, reasoningEffort, streamCb);
            if (last.ok || !isRetryable(last)) return last;
            if (attempt < MAX_RETRY) {
                long backoff = (1L << (attempt - 1)) * 1000L;
                if (sink != null) sink.onStatus("网络波动，正在自动重试（第 " + (attempt + 1) + " 次）…");
                if (logger != null) {
                    logger.warn("LLM", "Retryable error (round=" + round + ", attempt=" + attempt
                            + ", code=" + last.httpCode + "), backoff " + backoff + "ms");
                }
                try { Thread.sleep(backoff); } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    return last;
                }
            }
        }
        return last;
    }

    private static boolean isRetryable(OperitLlmClient.LlmResponse r) {
        if (r == null) return true;
        int c = r.httpCode;
        if (c == 429 || c == 500 || c == 502 || c == 503 || c == 504) return true;
        String err = r.error.toLowerCase();
        return err.indexOf("timeout") >= 0 || err.indexOf("timed out") >= 0 || err.indexOf("reset") >= 0;
    }

    private static JSONObject buildUserMessage(String prompt, JSONArray images) throws JSONException {
        boolean hasImages = images != null && images.length() > 0;
        if (!hasImages) {
            return new JSONObject().put("role", "user").put("content", prompt);
        }
        JSONArray content = new JSONArray();
        content.put(new JSONObject().put("type", "text").put("text", prompt));
        for (int i = 0; i < images.length(); i++) {
            String du = images.optString(i, "");
            if (du.startsWith("data:")) {
                content.put(new JSONObject().put("type", "image_url")
                        .put("image_url", new JSONObject().put("url", du)));
            }
        }
        return new JSONObject().put("role", "user").put("content", content);
    }

    private static String sanitizeFinalAnswer(String text) {
        if (text == null) return "";
        return ToolCallParser.stripToolSyntax(text).trim();
    }

    private static JSONObject makeErr(String msg) {
        JSONObject o = new JSONObject();
        try { o.put("ok", false).put("error", msg); } catch (JSONException ignored) {}
        return o;
    }

    private static void recordTrace(
            JSONArray trace, int round, String toolId, String rawId,
            String format, JSONObject args, JSONObject result, long elapsedMs) {
        try {
            JSONObject rec = new JSONObject();
            rec.put("round", round);
            rec.put("tool", toolId);
            rec.put("rawId", rawId);
            rec.put("format", format);
            rec.put("args", args);
            rec.put("elapsedMs", elapsedMs);
            rec.put("ok", result.optBoolean("ok", !result.has("error")));
            rec.put("error", result.optString("error", ""));
            String full = result.toString();
            rec.put("result", full.length() > 3000 ? full.substring(0, 3000) + "…（已截断）" : full);
            trace.put(rec);
        } catch (JSONException ignored) {}
    }
}
